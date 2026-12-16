import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export interface Config {
  testGlobs: string[];
  sourceGlobs: string[];
  ignore: string[];
  testCommands: string[];
  maxLinesPerCycle: number;
  refactorSlack: number;
  root: string | null;
}

export const CONFIG_FILE = ".agent-test-first.json";
export const STATE_DIR = ".agent-test-first";

export const DEFAULTS: Config = {
  testGlobs: [
    "**/test_*.py",
    "**/*_test.py",
    "**/tests/**",
    "**/test/**",
    "**/__tests__/**",
    "**/*.test.*",
    "**/*.spec.*",
    "**/*_test.go",
    "**/*Tests.cs",
    "**/*Test.cs",
    "**/*Test.java",
    "**/*Tests.java",
    "**/*_spec.rb",
    "**/spec/**",
    "**/*Test.php",
    "**/conftest.py",
  ],
  sourceGlobs: [],
  ignore: [
    "**/*.md",
    "**/*.txt",
    "**/*.json",
    "**/*.lock",
    "**/*.yml",
    "**/*.yaml",
    "**/*.toml",
    "**/.gitignore",
    "docs/**",
    "**/*.svg",
    "**/*.png",
  ],
  testCommands: [],
  maxLinesPerCycle: 80,
  refactorSlack: 5,
  root: null,
};

export function findRoot(cwd: string, env: NodeJS.ProcessEnv = process.env): string {
  if (env.AGENT_TFC_ROOT) return resolve(env.AGENT_TFC_ROOT);
  try {
    const cfg = JSON.parse(readFileSync(join(cwd, CONFIG_FILE), "utf8")) as { root?: string };
    if (cfg.root) return resolve(cwd, cfg.root);
  } catch {
    // no config in cwd
  }
  try {
    return (
      execFileSync("git", ["rev-parse", "--show-toplevel"], {
        cwd,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim() || cwd
    );
  } catch {
    return cwd;
  }
}

export function loadConfig(root: string): Config {
  const file = join(root, CONFIG_FILE);
  if (!existsSync(file)) return { ...DEFAULTS };
  const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<Config>;
  const num = (v: unknown, d: number, name: string): number => {
    if (v === undefined) return d;
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0)
      throw new Error(`${CONFIG_FILE}: ${name} must be a whole number of 0 or more`);
    return v;
  };
  return {
    testGlobs: raw.testGlobs ?? DEFAULTS.testGlobs,
    sourceGlobs: raw.sourceGlobs ?? DEFAULTS.sourceGlobs,
    ignore: raw.ignore ?? DEFAULTS.ignore,
    testCommands: raw.testCommands ?? DEFAULTS.testCommands,
    maxLinesPerCycle: num(raw.maxLinesPerCycle, DEFAULTS.maxLinesPerCycle, "maxLinesPerCycle"),
    refactorSlack: num(raw.refactorSlack, DEFAULTS.refactorSlack, "refactorSlack"),
    root: raw.root ?? null,
  };
}
