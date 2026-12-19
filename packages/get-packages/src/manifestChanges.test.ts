import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import fixturez from "fixturez";
import { expect, it } from "vitest";
import { getManifestChanges, getPackages } from "./index.ts";

const f = fixturez(__dirname);

it("returns line edits only for manifests in the discovered workspace", async () => {
  const cwd = f.copy("yarn-workspace-base");
  const git = (...args: string[]) => execFileSync("git", args, { cwd });
  git("init", "-q");
  mkdirSync(path.join(cwd, "outside"));
  const outside = path.join(cwd, "outside/package.json");
  writeFileSync(outside, "{}\n");
  const manifest = path.join(cwd, "packages/pkg-a/package.json");
  writeFileSync(manifest, '{\n "name":"pkg-a",\n "version":"1.0.0"\n}\n');
  git("add", ".");
  git(
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-qm",
    "base"
  );
  const clean = await getPackages(cwd);
  expect(await getManifestChanges(clean, "HEAD")).toEqual([]);

  writeFileSync(manifest, '{\n "name":"pkg-a",\n "version":"2.0.0"\n}\n');
  appendFileSync(outside, "\n");
  const workspace = await getPackages(path.dirname(manifest));
  const pkg = workspace.packages.find(
    (item) => item.packageJson.name === "pkg-a"
  );
  expect(await getManifestChanges(workspace, "HEAD")).toEqual([
    { pkg, added: [3], removed: [3] },
  ]);
});
