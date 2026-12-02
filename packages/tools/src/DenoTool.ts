import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { parse, type ParseError } from "jsonc-parser";
import { glob, globSync } from "tinyglobby";
import {
  InvalidMonorepoError,
  type Package,
  type PackageJSON,
  type Tool,
} from "./Tool.ts";

const denoFiles = ["deno.json", "deno.jsonc"];
type Manifest = Partial<PackageJSON> & {
  exports?: string | Record<string, string>;
  workspace?: string[] | { members: string[] };
  workspaces?: string[] | { packages: string[] };
};
type File = { name: string; data: Manifest };

function parseManifest(name: string, text: string): File {
  if (name === "package.json") return { name, data: JSON.parse(text) };
  const errors: ParseError[] = [];
  const data = parse(text, errors, { allowTrailingComma: true });
  if (
    errors.length ||
    !data ||
    typeof data !== "object" ||
    Array.isArray(data)
  ) {
    throw new SyntaxError(`Invalid ${name}`);
  }
  return { name, data };
}

function missing(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    err.code === "ENOENT"
  );
}

async function readManifest(
  dir: string,
  names: string[]
): Promise<File | undefined> {
  for (const name of names) {
    try {
      return parseManifest(
        name,
        await fsp.readFile(path.join(dir, name), "utf8")
      );
    } catch (err) {
      if (!missing(err)) throw err;
    }
  }
}

function readManifestSync(dir: string, names: string[]): File | undefined {
  for (const name of names) {
    try {
      return parseManifest(name, fs.readFileSync(path.join(dir, name), "utf8"));
    } catch (err) {
      if (!missing(err)) throw err;
    }
  }
}

function members(deno: File | undefined): string[] | undefined {
  const workspace = deno?.data.workspace;
  if (workspace === undefined) return undefined;
  const list = Array.isArray(workspace) ? workspace : workspace?.members;
  if (
    (!Array.isArray(workspace) &&
      workspace &&
      Object.keys(workspace).some((key) => key !== "members")) ||
    !Array.isArray(list) ||
    !list.every((member) => typeof member === "string")
  ) {
    throw new InvalidMonorepoError("Expected a list of Deno workspace members");
  }
  return list;
}

// Deno treats explicit directories separately from glob results; exclusions only affect the latter.
function memberPatterns(
  rootDir: string,
  list: string[],
  manifest: string,
  deno: boolean
) {
  const paths: string[] = [];
  const patterns: string[] = [];
  for (const entry of new Set(list)) {
    const member = entry.replace(/^!/, "");
    const relative = path.relative(rootDir, path.resolve(rootDir, member));
    if (
      path.isAbsolute(member) ||
      relative === ".." ||
      relative.startsWith(".." + path.sep)
    ) {
      throw new InvalidMonorepoError(
        `Workspace member outside the root: ${entry}`
      );
    }
    if (!relative) {
      if (deno)
        throw new InvalidMonorepoError(
          "A Deno workspace cannot include itself"
        );
      continue;
    }
    if (entry.startsWith("!") || /[*?]/.test(member)) {
      // Deno supports * and ? but treats brackets, braces and parentheses literally.
      const pattern = entry.replace(/[()[\]{}|]/g, "\\$&").replace(/\/$/, "");
      patterns.push(`${pattern}/${manifest}`);
    } else {
      paths.push(relative);
    }
  }
  return { paths, patterns, deno };
}

function workspacePatterns(
  rootDir: string,
  deno: File | undefined,
  npm: File | undefined
) {
  const list = members(deno);
  if (!list) throw new InvalidMonorepoError(`No Deno workspace in ${rootDir}`);
  const workspaces = npm?.data.workspaces;
  const npmMembers = Array.isArray(workspaces)
    ? workspaces
    : workspaces?.packages;
  return [
    memberPatterns(rootDir, list, "{deno.json,deno.jsonc,package.json}", true),
    memberPatterns(rootDir, npmMembers ?? [], "package.json", false),
  ];
}

type Group = ReturnType<typeof memberPatterns> & { files: string[] };

function directories(rootDir: string, groups: Group[]) {
  const dirs = new Map<string, boolean>();
  for (const { paths, files, deno } of groups) {
    const found = new Set(files.map((file) => path.dirname(file)));
    for (const dir of [...paths, ...found]) {
      const absolute = path.resolve(rootDir, dir);
      if (absolute === rootDir) {
        if (deno)
          throw new InvalidMonorepoError(
            "A Deno workspace cannot include itself"
          );
        continue;
      }
      if (deno && dirs.has(absolute)) {
        throw new InvalidMonorepoError(
          `Duplicate Deno workspace member: ${dir}`
        );
      }
      dirs.set(absolute, !deno || dirs.get(absolute) === true);
    }
  }
  return [...dirs.keys()]
    .sort()
    .map((dir) => ({ dir, needsNpm: dirs.get(dir)! }));
}

function asPackage(
  rootDir: string,
  dir: string,
  deno: File | undefined,
  npm: File | undefined,
  needsNpm = false
): Package | undefined {
  if (!deno && !npm && !fs.statSync(dir, { throwIfNoEntry: false })) {
    return undefined;
  }
  if (needsNpm ? !npm : !deno && !npm) {
    throw new InvalidMonorepoError(`No workspace manifest in ${dir}`);
  }
  // An unnamed Deno config can supply settings for a colocated npm package.
  const file =
    deno?.data.name && deno.data.version && deno.data.exports ? deno : npm;
  if (!file || !file.data.name || !file.data.version) return undefined;
  return {
    dir,
    relativeDir: path.relative(rootDir, dir) || ".",
    manifestPath: path.join(dir, file.name),
    packageJson: file.data as PackageJSON,
  };
}

const globOptions = {
  ignore: ["**/node_modules/**", "**/.git/**"],
  expandDirectories: false,
  caseSensitiveMatch: false,
  followSymbolicLinks: false,
};
const isPackage = (pkg: Package | undefined): pkg is Package =>
  pkg !== undefined;

export const DenoTool: Tool = {
  type: "deno",

  async isMonorepoRoot(dir) {
    return members(await readManifest(dir, denoFiles)) !== undefined;
  },

  isMonorepoRootSync(dir) {
    return members(readManifestSync(dir, denoFiles)) !== undefined;
  },

  async getPackages(directory) {
    const rootDir = path.resolve(directory);
    const load = (dir: string) =>
      Promise.all([
        readManifest(dir, denoFiles),
        readManifest(dir, ["package.json"]),
      ]);
    const root = await load(rootDir);
    const groups = await Promise.all(
      workspacePatterns(rootDir, ...root).map(async (group) => ({
        ...group,
        files: await glob(group.patterns, { cwd: rootDir, ...globOptions }),
      }))
    );
    const packages = await Promise.all(
      directories(rootDir, groups).map(async ({ dir, needsNpm }) => {
        const [deno, npm] = await load(dir);
        return asPackage(rootDir, dir, deno, npm, needsNpm);
      })
    );
    return {
      tool: DenoTool,
      rootDir,
      rootPackage: asPackage(rootDir, rootDir, ...root),
      packages: packages.filter(isPackage),
    };
  },

  getPackagesSync(directory) {
    const rootDir = path.resolve(directory);
    const load = (dir: string) =>
      [
        readManifestSync(dir, denoFiles),
        readManifestSync(dir, ["package.json"]),
      ] as const;
    const root = load(rootDir);
    const groups = workspacePatterns(rootDir, ...root).map((group) => ({
      ...group,
      files: globSync(group.patterns, { cwd: rootDir, ...globOptions }),
    }));
    const packages = directories(rootDir, groups).map(({ dir, needsNpm }) =>
      asPackage(rootDir, dir, ...load(dir), needsNpm)
    );
    return {
      tool: DenoTool,
      rootDir,
      rootPackage: asPackage(rootDir, rootDir, ...root),
      packages: packages.filter(isPackage),
    };
  },
};
