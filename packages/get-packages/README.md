# @manypkg/get-packages

> A simple utility to get the packages from a monorepo, whether they're using Yarn, npm, Lerna, pnpm, Bun or Rush

This library exports `getPackages` and `getPackagesSync`. It is intended mostly for use of developers building tools that want to support different kinds of monorepos as an easy way to write tools without having to write tool-specific code. It supports Yarn, npm, Lerna, pnpm, Bun, Rush and single-package repos(where the only package is the the same as the root package). This library uses `@manypkg/find-root` to search up from the directory that's passed to `getPackages` or `getPackagesSync` to find the project root.

```typescript
import { getPackages, getPackagesSync } from "@manypkg/get-packages";

const { tool, packages, rootPackage, rootDir } = await getPackages(
  process.cwd()
);
const { tool, packages, rootPackage, rootDir } = getPackagesSync(process.cwd());

// From @manypkg/tools

interface Tool {
  readonly type: string;
  isMonorepoRoot(directory: string): Promise<boolean>;
  isMonorepoRootSync(directory: string): boolean;
  getPackages(directory: string): Promise<Packages>;
  getPackagesSync(directory: string): Packages;
}

interface Package {
  packageJson: PackageJSON;
  dir: string;
  relativeDir: string;
}

interface Packages {
  tool: Tool;
  packages: Package[];
  rootPackage?: Package;
  rootDir: string;
}
```

## Review tracked manifest edits

Use the same discovered workspace to locate version and dependency edits since a Git revision.

```js
import { getManifestChanges, getPackages } from "@manypkg/get-packages";

const workspace = await getPackages(process.cwd());
for (const { pkg, added, removed } of await getManifestChanges(
  workspace,
  "HEAD"
)) {
  console.log(pkg.relativeDir, added, removed);
}
```

The result includes tracked package.json files in the current workspace, including a root package when supported. Added line numbers refer to the working copy and removed line numbers refer to the revision. Both are one-based. Deleted packages, untracked files and manifests outside the workspace are excluded. The method requires Git and rejects on Git errors or a diff larger than 4 MiB. Ordinary package discovery runs no Git commands.
