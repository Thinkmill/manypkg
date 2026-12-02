import { describe, expect, it } from "vitest";
import fixturez from "fixturez";
import path from "node:path";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { DenoTool } from "@manypkg/tools";
import { DEFAULT_TOOLS } from "@manypkg/find-root";
import { getPackages, getPackagesSync } from "./index.ts";

const f = fixturez(__dirname);

type GetPackages = typeof getPackages | typeof getPackagesSync;

let runTests = (getPackages: GetPackages) => {
  it("discovers named Deno and npm packages with the opt-in Deno tool", async () => {
    const dir = f.copy("deno-workspace");
    const result = await getPackages(path.join(dir, "packages", "node"), {
      tools: [DenoTool],
    });
    expect(result.tool.type).toBe("deno");
    expect(result.rootDir).toBe(dir);
    expect(result.rootPackage).toBeUndefined();
    expect(
      result.packages.map((pkg) => [
        pkg.packageJson.name,
        path.relative(dir, pkg.manifestPath!),
      ])
    ).toEqual([
      ["extra", path.join("npm", "extra", "package.json")],
      ["@test/jsr", path.join("packages", "jsr", "deno.json")],
      ["node-member", path.join("packages", "node", "package.json")],
    ]);
    expect(result.packages[1].packageJson).toHaveProperty(
      "imports.std",
      "jsr:@std/assert"
    );
    expect(result.packages[2].packageJson.dependencies).toEqual({
      "yocto-queue": "^1.0.0",
    });
  });

  it("prefers deno.json to deno.jsonc and reports the root package separately", async () => {
    const dir = f.copy("deno-workspace");
    writeFileSync(
      path.join(dir, "deno.json"),
      '{"name":"@test/root","version":"1.0.0","exports":"./mod.ts","workspace":["packages/jsr","!packages/jsr"]}'
    );
    writeFileSync(
      path.join(dir, "packages/jsr/package.json"),
      '{"name":"node-alias","version":"2.0.0"}'
    );
    const result = await getPackages(dir, {
      tools: [DenoTool, ...DEFAULT_TOOLS],
    });
    expect(result.rootPackage?.packageJson.name).toBe("@test/root");
    expect(result.rootPackage?.manifestPath).toBe(path.join(dir, "deno.json"));
    expect(result.packages.map((pkg) => pkg.packageJson.name)).toEqual([
      "extra",
      "@test/jsr",
      "node-member",
    ]);
    expect((await getPackages(path.join(dir, "packages/node"))).tool.type).toBe(
      "root"
    );
  });

  it("accepts npm workspace objects and skips absent member directories", async () => {
    const dir = f.copy("deno-workspace");
    writeFileSync(
      path.join(dir, "deno.json"),
      JSON.stringify({ workspace: ["missing"] })
    );
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ workspaces: { packages: ["npm/*", "absent"] } })
    );
    const result = await getPackages(dir, { tools: [DenoTool] });
    expect(result.packages.map((pkg) => pkg.packageJson.name)).toEqual([
      "extra",
    ]);
  });

  it("uses Deno glob syntax for member paths", async () => {
    const dir = f.copy("deno-workspace");
    renameSync(
      path.join(dir, "packages/jsr"),
      path.join(dir, "packages/{jsr,node}")
    );
    renameSync(
      path.join(dir, "packages/node"),
      path.join(dir, "packages/[id]node")
    );
    writeFileSync(path.join(dir, "package.json"), "{}");
    writeFileSync(
      path.join(dir, "deno.json"),
      JSON.stringify({
        workspace: ["packages/{jsr,node}", "packages/[id]N*", "packages/[e]*"],
      })
    );
    const result = await getPackages(dir, { tools: [DenoTool] });
    expect(result.packages.map((pkg) => pkg.packageJson.name)).toEqual([
      "node-member",
      "@test/jsr",
    ]);
  });

  it("deduplicates identical entries and overlapping globs in Deno workspaces", async () => {
    const dir = f.copy("deno-workspace");
    writeFileSync(path.join(dir, "package.json"), "{}");
    writeFileSync(
      path.join(dir, "deno.json"),
      JSON.stringify({
        workspace: [
          "packages/node",
          "packages/node",
          "packages/j*",
          "packages/js*",
        ],
      })
    );
    const result = await getPackages(dir, { tools: [DenoTool] });
    expect(result.packages.map((pkg) => pkg.packageJson.name)).toEqual([
      "@test/jsr",
      "node-member",
    ]);
  });

  it("rejects invalid Deno workspace members", async () => {
    const dir = f.copy("deno-workspace");
    mkdirSync(path.join(dir, "empty"));
    for (const workspace of [
      ["empty"],
      ["../outside"],
      ["."],
      ["**"],
      ["packages/*", "packages/jsr"],
      ["packages/jsr", "./packages/jsr"],
      { members: [], exclude: [] },
    ]) {
      writeFileSync(path.join(dir, "deno.json"), JSON.stringify({ workspace }));
      await expect(async () =>
        getPackages(dir, { tools: [DenoTool] })
      ).rejects.toThrow(/workspace/i);
    }
  });

  it("should resolve workspaces for yarn", async () => {
    const dir = f.copy("yarn-workspace-base");

    // Test for both root and subdirectories
    for (const location of [".", "packages", "packages/pkg-a"]) {
      const allPackages = await getPackages(path.join(dir, location));

      if (allPackages.packages === null) {
        return expect(allPackages.packages).not.toBeNull();
      }

      expect(allPackages.packages[0].packageJson.name).toEqual(
        "yarn-workspace-base-pkg-a"
      );
      expect(allPackages.packages[1].packageJson.name).toEqual(
        "yarn-workspace-base-pkg-b"
      );
      expect(allPackages.tool.type).toEqual("yarn");
    }
  });

  it("should resolve workspaces for npm", async () => {
    const dir = f.copy("npm-workspace-base");

    // Test for both root and subdirectories
    for (const location of [".", "packages", "packages/pkg-a"]) {
      const allPackages = await getPackages(path.join(dir, location));

      if (allPackages.packages === null) {
        return expect(allPackages.packages).not.toBeNull();
      }

      expect(allPackages.packages[0].packageJson.name).toEqual(
        "npm-workspace-base-pkg-a"
      );
      expect(allPackages.packages[1].packageJson.name).toEqual(
        "npm-workspace-base-pkg-b"
      );
      expect(allPackages.tool.type).toEqual("npm");
    }
  });

  it("should resolve yarn workspaces if the yarn option is passed and packages field is used", async () => {
    const allPackages = await getPackages(f.copy("yarn-workspace-base"));

    if (allPackages.packages === null) {
      return expect(allPackages.packages).not.toBeNull();
    }
    expect(allPackages.packages[0].packageJson.name).toEqual(
      "yarn-workspace-base-pkg-a"
    );
    expect(allPackages.packages[1].packageJson.name).toEqual(
      "yarn-workspace-base-pkg-b"
    );
    expect(allPackages.tool.type).toEqual("yarn");
  });

  it("should resolve workspaces for pnpm", async () => {
    const dir = f.copy("pnpm-workspace-base");

    // Test for both root and subdirectories
    for (const location of [".", "packages", "packages/pkg-a"]) {
      const allPackages = await getPackages(path.join(dir, location));

      if (allPackages.packages === null) {
        return expect(allPackages.packages).not.toBeNull();
      }

      expect(allPackages.packages[0].packageJson.name).toEqual(
        "pnpm-workspace-base-pkg-a"
      );
      expect(allPackages.packages[1].packageJson.name).toEqual(
        "pnpm-workspace-base-pkg-b"
      );
      expect(allPackages.tool.type).toEqual("pnpm");
    }
  });

  it("should resolve workspace for pnpm with exclude rules", async () => {
    const allPackages = await getPackages(
      f.copy("pnpm-exclude-workspace-case")
    );

    expect(allPackages.packages[0].packageJson.name).toEqual(
      "pnpm-exclude-workspace-case-pkg-a"
    );
    expect(allPackages.packages[1].packageJson.name).toEqual(
      "pnpm-exclude-workspace-case-pkg-b"
    );
    expect(allPackages.packages.length).toEqual(2);
    expect(allPackages.tool.type).toEqual("pnpm");
  });

  it("should resolve workspaces for bun", async () => {
    const dir = f.copy("bun-workspace-base");

    // Test for both root and subdirectories
    for (const location of [".", "packages", "packages/pkg-a"]) {
      const allPackages = await getPackages(path.join(dir, location));

      if (allPackages.packages === null) {
        return expect(allPackages.packages).not.toBeNull();
      }

      expect(allPackages.packages[0].packageJson.name).toEqual(
        "bun-workspace-base-pkg-a"
      );
      expect(allPackages.packages[1].packageJson.name).toEqual(
        "bun-workspace-base-pkg-b"
      );
      expect(allPackages.tool.type).toEqual("bun");
    }
  });

  it("should resolve workspaces for bun with JSON lock file", async () => {
    const dir = f.copy("basic-bun-json-lock");

    // Test for both root and subdirectories
    for (const location of [".", "packages", "packages/package-one"]) {
      const allPackages = await getPackages(path.join(dir, location));

      if (allPackages.packages === null) {
        return expect(allPackages.packages).not.toBeNull();
      }

      expect(allPackages.packages[0].packageJson.name).toEqual(
        "basic-bun-json-lock-package-one"
      );
      expect(allPackages.packages).toHaveLength(1);
      expect(allPackages.tool.type).toEqual("bun");
    }
  });

  it("should resolve workspaces for bun with object-form workspaces", async () => {
    const dir = f.copy("bun-object-workspace-base");

    // Test for both root and subdirectories
    for (const location of [".", "packages", "packages/pkg-a"]) {
      const allPackages = await getPackages(path.join(dir, location));

      if (allPackages.packages === null) {
        return expect(allPackages.packages).not.toBeNull();
      }

      expect(allPackages.packages[0].packageJson.name).toEqual(
        "bun-object-workspace-base-pkg-a"
      );
      expect(allPackages.packages[1].packageJson.name).toEqual(
        "bun-object-workspace-base-pkg-b"
      );
      expect(allPackages.tool.type).toEqual("bun");
    }
  });

  it("should resolve workspaces for lerna", async () => {
    const dir = f.copy("lerna-workspace-base");

    // Test for both root and subdirectories
    for (const location of [".", "packages", "packages/pkg-b"]) {
      const allPackages = await getPackages(path.join(dir, location));

      if (allPackages.packages === null) {
        return expect(allPackages.packages).not.toBeNull();
      }

      expect(allPackages.packages[0].packageJson.name).toEqual(
        "lerna-workspace-base-pkg-a"
      );
      expect(allPackages.packages[1].packageJson.name).toEqual(
        "lerna-workspace-base-pkg-b"
      );
      expect(allPackages.packages).toHaveLength(2);
      expect(allPackages.tool.type).toEqual("lerna");
    }
  });

  it("should resolve workspaces for lerna without explicit packages config", async () => {
    const allPackages = await getPackages(f.copy("basic-lerna"));

    if (allPackages.packages === null) {
      return expect(allPackages.packages).not.toBeNull();
    }

    expect(allPackages.packages[0].packageJson.name).toEqual(
      "@manypkg/basic-lerna-fixture-pkg-one"
    );
    expect(allPackages.packages).toHaveLength(1);
    expect(allPackages.tool.type).toEqual("lerna");
  });

  it("should resolve the main package if there is only a single package", async () => {
    const path = f.copy("root-only");
    const allPackages = await getPackages(path);

    if (allPackages.packages === null) {
      return expect(allPackages.packages).not.toBeNull();
    }

    expect(allPackages.rootDir).toEqual(path);
    expect(allPackages.packages[0].relativeDir).toEqual(".");
    expect(allPackages.packages.length).toEqual(1);
    expect(allPackages.tool.type).toEqual("root");
  });

  it("should throw an error if a package.json is missing the name field", async () => {
    try {
      const allPackages = await getPackagesSync(f.copy("no-name-field"));
    } catch (err) {
      expect(
        !!err && typeof err === "object" && "message" in err && err.message
      ).toBe(
        'The following package.jsons are missing the "name" field:\npackages/pkg-a/package.json\npackages/pkg-b/package.json'
      );
    }
  });

  it("should not crash on cyclic deps", async () => {
    const allPackages = await getPackages(f.copy("local-deps-cycle"));

    if (allPackages.packages === null) {
      return expect(allPackages.packages).not.toBeNull();
    }

    expect(allPackages.packages[0].packageJson.name).toEqual(
      "@manypkg/cyclic-dep"
    );
    expect(allPackages.tool.type).toEqual("yarn");
  });
};

describe("getPackages", () => {
  runTests(getPackages);
});

describe("getPackagesSync", () => {
  runTests(getPackagesSync);
});
