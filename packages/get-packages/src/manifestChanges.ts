import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { patchCoordinates } from "@mattbusel/throng-review/coordinates";
import type { Package, Packages } from "@manypkg/tools";

export interface ManifestChange {
  pkg: Package;
  added: number[];
  removed: number[];
}

/** Locate tracked manifest changes in the current workspace relative to a revision. */
export async function getManifestChanges(
  workspace: Packages,
  since: string
): Promise<ManifestChange[]> {
  if (!since) throw new Error("Expected a Git revision");
  const manifests = new Map<string, Package>();
  for (const pkg of workspace.packages) {
    manifests.set(path.join(pkg.dir, "package.json"), pkg);
  }
  if (workspace.rootPackage) {
    manifests.set(
      path.join(workspace.rootDir, "package.json"),
      workspace.rootPackage
    );
  }
  // One Git read regardless of workspace size. Keep file names NUL-delimited
  // so that spaces and tabs do not need shell quoting or Git unescaping.
  const { stdout } = await promisify(execFile)(
    "git",
    [
      "diff",
      "--no-color",
      "--no-ext-diff",
      "--no-textconv",
      "--relative",
      "--no-renames",
      "--diff-filter=AM",
      "--numstat",
      "-z",
      "-U0",
      "--end-of-options",
      since,
      "--",
      ":(glob)**/package.json",
    ],
    { cwd: workspace.rootDir, maxBuffer: 4 * 1024 * 1024 }
  );
  if (!stdout) return [];
  const [stats, body] = stdout.split("\0\0");
  const files = stats.split("\0");
  const patches = body?.split(/^diff --git /m).slice(1);
  if (patches?.length !== files.length)
    throw new Error("Incomplete manifest diff");

  const changes: ManifestChange[] = [];
  for (const [i, entry] of files.entries()) {
    const file = entry.replace(/^[^\t]+\t[^\t]+\t/, "");
    const pkg = manifests.get(path.join(workspace.rootDir, file));
    if (!pkg) continue;
    const added: number[] = [];
    const removed: number[] = [];
    for (const row of patchCoordinates(patches[i])) {
      if (row.type === "added") added.push(row.newLine);
      if (row.type === "removed") removed.push(row.oldLine);
    }
    if (added.length || removed.length) changes.push({ pkg, added, removed });
  }
  return changes;
}
