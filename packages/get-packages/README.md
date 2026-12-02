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

### Deno workspaces

Use the Deno tool to discover packages in a [Deno workspace](https://docs.deno.com/runtime/fundamentals/workspaces/). Pass it first when Deno should take precedence in a project that also declares an npm workspace.

```ts
import { DEFAULT_TOOLS } from "@manypkg/find-root";
import { getPackages } from "@manypkg/get-packages";
import { DenoTool } from "@manypkg/tools";

const { packages } = await getPackages(process.cwd(), {
  tools: [DenoTool, ...DEFAULT_TOOLS],
});
```

Use `{ tools: [DenoTool] }` to search only for Deno workspaces. Both options also work with `getPackagesSync`. Deno detection is opt-in because consumers that edit manifests may assume every package lives in a `package.json`.

The root must declare `workspace` in `deno.json` or `deno.jsonc`. Member directories come from this declaration and any root `package.json` workspaces. The result includes one package per directory. A Deno manifest with `name`, `version`, and `exports` supplies the package metadata. Other directories can provide a colocated `package.json` with a name and version. Settings-only members are omitted. The same rule determines whether the result has a `rootPackage`.

For each returned package, `manifestPath` is the absolute path of the selected manifest and `packageJson` contains its original fields. Deno `imports` retain their import-map semantics.
