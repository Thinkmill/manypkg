import { describe, expect, it } from "vitest";
import fixturez from "fixturez";
import stripAnsi from "strip-ansi";
import { exec } from "tinyexec";
import fs from "node:fs";
import path from "node:path";

const f = fixturez(__dirname);

function stripNodeWarnings(str: string) {
  return str
    .replace(/^\(node:\d+\) ExperimentalWarning:.+(\r?\n)?/gm, "")
    .replace(/^\(Use \`node --trace-warnings \.\.\.\`.+(\r?\n)?/gm, "");
}

describe("Run command", () => {
  it.each([
    ["package-one", "start", 0],
    ["package-one", "test", 0],
    ["packages/package-two", "start", 0],
    ["package-two-one", "start", 0],
    ["package", "start", 1],
    ["package-two", "start", 1],
    ["package-two-one", "something", 1],
    ["package-three", "start", 1],
    ["pkg-one", "start", 0],
    ["pkg-two", "start", 1],
    ["@manypkg/basic-fixture-pkg-two", "start", 0],
    ["pkg-two-one", "start", 0],
  ])(
    'should execute "%s %s" and exit with %i',
    async (arg0, arg1, expectedExitCode) => {
      const { exitCode, stdout, stderr } = await executeBin(
        f.find("basic-with-scripts"),
        "run",
        arg0,
        arg1
      );
      expect(exitCode).toBe(expectedExitCode);
      expect(stripAnsi(stdout.toString())).toMatchSnapshot("stdout");
      expect(stripAnsi(stripNodeWarnings(stderr.toString()))).toMatchSnapshot(
        "stderr"
      );
    }
  );
});

describe("Workspace names", () => {
  it.each(["check", "fix"])(
    "reports all conflicting manifests on %s",
    async (command) => {
      const root = f.copy("basic-npm");
      const rootManifest = fs.readFileSync(
        path.join(root, "package.json"),
        "utf8"
      );
      const name = JSON.parse(rootManifest).name;
      const contents = JSON.stringify({ name, version: "1.0.0" });
      const manifests = ["package-one", "copy"].map((dir) =>
        path.join("packages", dir, "package.json")
      );
      for (const manifest of manifests) {
        fs.mkdirSync(path.join(root, path.dirname(manifest)), {
          recursive: true,
        });
        fs.writeFileSync(path.join(root, manifest), contents);
      }
      const { exitCode, stderr } = await executeBin(root, command);
      expect(exitCode).toBe(1);
      expect(stripAnsi(stderr)).toContain(`Duplicate package name "${name}"`);
      for (const manifest of ["package.json", ...manifests]) {
        expect(stripAnsi(stderr).split(/\r?\n/)).toContain(
          `☔️ error ${manifest}`
        );
      }
      for (const manifest of manifests) {
        expect(fs.readFileSync(path.join(root, manifest), "utf8")).toBe(
          contents
        );
      }
      expect(fs.readFileSync(path.join(root, "package.json"), "utf8")).toBe(
        rootManifest
      );
    }
  );

  it("does not count a standalone package twice", async () => {
    const { exitCode } = await executeBin(f.copy("single-pkg"), "check");
    expect(exitCode).toBe(0);
  });

  it("reports a missing name without an internal stack trace", async () => {
    const root = f.copy("basic-pnpm");
    const manifest = path.join("packages", "package-one", "package.json");
    fs.writeFileSync(path.join(root, manifest), "{}");
    const { exitCode, stderr } = await executeBin(root, "check");
    expect(exitCode).toBe(1);
    expect(stripAnsi(stripNodeWarnings(stderr)).trim()).toBe(
      `☔️ error The following package.jsons are missing the "name" field:\n☔️ error ${manifest}`
    );
  });
});

describe("Fix command", () => {
  it.each([
    ["package-one", "fix", "lf", 0],
    ["package-one", "fix", "crlf", 0],
  ] as const satisfies [string, string, LineEndings, number][])(
    'should execute "%s %s" without changing line endings from %s',
    async (arg0, arg1, sourceLineEnding, expectedExitCode) => {
      // arrange
      const temp = f.copy("basic-with-scripts");
      const filePath = path.join(temp, "package.json");
      convertFileLineEndings(filePath, sourceLineEnding);
      // act
      const { exitCode } = await executeBin(temp, "fix", arg0, arg1);
      // assert
      expect(exitCode).toBe(expectedExitCode);
      const fixedPackageFile = fs.readFileSync(filePath, "utf8");
      f.cleanup();
      expect(detectLineEndings(fixedPackageFile)).toBe(sourceLineEnding);
    }
  );
});

type LineEndings = "crlf" | "lf";

function convertFileLineEndings(path: string, targetLineEnding: LineEndings) {
  let file = fs.readFileSync(path, "utf8");
  // detect mixed line endings
  if (
    file.includes("\r\n") &&
    (file.match(/\r\n/g) || []).length !== (file.match(/\n/g) || []).length
  ) {
    throw new Error("mixed line endings in fixture file: " + path);
  }
  // if the line endings match, we don't need to convert the file
  if (file.includes("\r\n") === (targetLineEnding === "crlf")) {
    return;
  }
  const sourceLineEndingText = targetLineEnding === "crlf" ? "\n" : "\r\n";
  const targetLineEndingText = targetLineEnding === "crlf" ? "\r\n" : "\r\n";
  fs.writeFileSync(
    path,
    file.replaceAll(sourceLineEndingText, targetLineEndingText)
  );
}

function executeBin(path: string, command: string, ...args: string[]) {
  return exec("node", [require.resolve("../bin.js"), command, ...args], {
    nodeOptions: {
      cwd: path,
      env: {
        ...process.env,
        NODE_OPTIONS: "--experimental-strip-types",
      },
    },
  });
}

function detectLineEndings(content: string) {
  return (content.includes("\r\n") ? "crlf" : "lf") satisfies LineEndings;
}
