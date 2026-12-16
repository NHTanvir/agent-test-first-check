import { parseArgs } from "node:util";
import { findRoot, loadConfig } from "./config.ts";
import { diff } from "./diff.ts";
import { type Agent, runHook } from "./hook.ts";
import { apply, plan } from "./init.ts";
import { runWrapped } from "./run.ts";
import { load, session, type UnreadableState } from "./state.ts";

export interface Io {
  out(text: string): void;
  err(text: string): void;
  cwd: string;
  readStdin(): string;
}

export const COMMANDS: [string, string][] = [
  ["hook --agent <claude|codex|gemini> --event <pre|post|prompt>", "Hook entry point; reads JSON on stdin"],
  [
    "run --session ID --root DIR --b64 <command>",
    "Run a test command and record its exit code (used by the rewritten commands)",
  ],
  ["init --agent <claude|codex|gemini> [--yes]", "Install the hooks and a default config (diff first)"],
  ["status [--session ID]", "Phase, last test run and the remaining line budget"],
];

const OPTIONS = {
  agent: { type: "string" },
  event: { type: "string" },
  session: { type: "string" },
  root: { type: "string" },
  b64: { type: "string" },
  yes: { type: "boolean" },
  command: { type: "string" },
  help: { type: "boolean", short: "h" },
} as const;

class UsageError extends Error {}

export const help = (): string =>
  [
    "Usage: agent-test-first-check <command>",
    "",
    ...COMMANDS.map(([u, d]) => `  ${u.padEnd(66)} ${d}`),
    "",
    "Exit codes: 0 ok, 2 usage, 3 unreadable state (treated as idle). `run` returns the test command's own code.",
  ].join("\n");

export async function main(argv: string[], io: Io): Promise<number> {
  try {
    return await run(argv, io);
  } catch (error) {
    io.err(`error: ${(error as Error).message}`);
    return 2;
  }
}

async function run(argv: string[], io: Io): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    options: OPTIONS,
    allowPositionals: true,
    strict: true,
  });
  const [command] = positionals;
  if (values.help || !command) {
    io.out(help());
    return command || values.help ? 0 : 2;
  }
  const root = values.root ?? findRoot(io.cwd);
  switch (command) {
    case "hook": {
      const agent = values.agent as Agent;
      const event = values.event as "pre" | "post" | "prompt";
      if (!["claude", "codex", "gemini"].includes(agent) || !["pre", "post", "prompt"].includes(event))
        throw new UsageError(
          "usage: agent-test-first-check hook --agent <claude|codex|gemini> --event <pre|post|prompt>",
        );
      try {
        const r = runHook(agent, event, io.readStdin(), io.cwd);
        if (r.stdout) io.out(r.stdout);
      } catch (error) {
        io.err(`agent-test-first-check hook: ${(error as Error).message}`);
      }
      return 0;
    }
    case "run": {
      if (!values.b64) throw new UsageError("run needs --b64");
      return runWrapped(values.b64, values.session ?? "default", root);
    }
    case "init": {
      const agent = values.agent as Agent | undefined;
      if (!agent || !["claude", "codex", "gemini"].includes(agent))
        throw new UsageError("init needs --agent claude|codex|gemini");
      const p = plan(root, agent, values.command ?? "agent-test-first-check");
      if (p.before === p.after) {
        io.out(`${p.file}: hooks already installed`);
        return 0;
      }
      io.out(diff(p.before, p.after, p.file));
      if (!values.yes) {
        io.out("\nNothing written. Run again with --yes to apply (an existing file is backed up to .bak).");
        return 0;
      }
      for (const l of apply(root, p)) io.out(l);
      return 0;
    }
    case "status": {
      const config = loadConfig(root);
      let state: ReturnType<typeof load>;
      try {
        state = load(root);
      } catch (error) {
        io.err((error as UnreadableState).message);
        return 3;
      }
      const s = session(state, values.session ?? Object.keys(state.sessions).at(-1) ?? "default");
      io.out(`test-first: ${state.enabled ? "on" : "off"}`);
      io.out(`phase: ${s.phase}${s.testChanged ? " (a test was changed since the last run)" : ""}`);
      io.out(
        s.lastRun
          ? `last run: ${s.lastRun.cmd} exit ${s.lastRun.exit}${s.lastRun.noTests ? " (no tests ran)" : ""} at ${s.lastRun.at}`
          : "last run: none",
      );
      const budget =
        s.phase === "red" ? config.maxLinesPerCycle : s.phase === "green" ? config.refactorSlack : 0;
      io.out(`budget left: ${Math.max(0, budget - s.linesThisCycle)} of ${budget} net lines`);
      return 0;
    }
    default:
      throw new UsageError(`unknown command "${command}". Run agent-test-first-check --help`);
  }
}
