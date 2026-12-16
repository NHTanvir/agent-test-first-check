import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { CONFIG_FILE, DEFAULTS, STATE_DIR } from "./config.ts";

export type Agent = "claude" | "codex" | "gemini";
type Json = Record<string, unknown>;
type Group = { hooks?: { command?: string }[] };

export const settingsFile = (a: Agent): string =>
  a === "claude" ? ".claude/settings.json" : a === "gemini" ? ".gemini/settings.json" : ".codex/hooks.json";

export function merge(existing: string | null, agent: Agent, prefix: string): string {
  let data: Json = {};
  if (existing?.trim()) {
    try {
      data = JSON.parse(existing) as Json;
    } catch (error) {
      throw new Error(`settings file is not plain JSON (${(error as Error).message}); add the hooks by hand`);
    }
  }
  const hooks = (
    typeof data.hooks === "object" && data.hooks !== null && !Array.isArray(data.hooks) ? data.hooks : {}
  ) as Record<string, Group[]>;
  const entry = (event: string, matcher?: string) => ({
    ...(matcher ? { matcher } : {}),
    hooks: [
      {
        type: "command",
        command: `${prefix} hook --agent ${agent} --event ${event}`,
        ...(agent === "gemini" ? { name: `test-first-${event}`, timeout: 5000 } : { timeout: 10 }),
      },
    ],
  });
  const plan: [string, ReturnType<typeof entry>][] =
    agent === "gemini"
      ? [
          ["BeforeTool", entry("pre", "write_file|replace|run_shell_command|mcp_.*")],
          ["AfterTool", entry("post", "run_shell_command")],
          ["BeforeAgent", entry("prompt", "*")],
        ]
      : [
          [
            "PreToolUse",
            entry("pre", agent === "claude" ? "Edit|MultiEdit|Write|NotebookEdit|Bash|mcp__.*" : "*"),
          ],
          ["PostToolUse", entry("post", agent === "claude" ? "Bash" : "*")],
          ["UserPromptSubmit", entry("prompt")],
        ];
  for (const [event, e] of plan)
    hooks[event] = [
      ...(hooks[event] ?? []).filter(
        (g) =>
          !(g.hooks ?? []).some((h) =>
            /\bhook --agent (?:claude|codex|gemini) --event (?:pre|post|prompt)\b/.test(h.command ?? ""),
          ),
      ),
      e,
    ];
  data.hooks = hooks;
  return `${JSON.stringify(data, null, 2)}\n`;
}

export function plan(
  root: string,
  agent: Agent,
  prefix: string,
): { file: string; before: string | null; after: string } {
  const file = join(root, settingsFile(agent));
  const before = existsSync(file) ? readFileSync(file, "utf8") : null;
  return { file, before, after: merge(before, agent, prefix) };
}

export function apply(root: string, p: { file: string; before: string | null; after: string }): string[] {
  const done: string[] = [];
  mkdirSync(dirname(p.file), { recursive: true });
  if (p.before !== null) {
    copyFileSync(p.file, `${p.file}.bak`);
    done.push(`backup ${p.file}.bak`);
  }
  writeFileSync(p.file, p.after);
  done.push(`wrote ${p.file}`);
  const cfg = join(root, CONFIG_FILE);
  if (!existsSync(cfg)) {
    writeFileSync(
      cfg,
      `${JSON.stringify({ testGlobs: DEFAULTS.testGlobs, sourceGlobs: DEFAULTS.sourceGlobs, ignore: DEFAULTS.ignore, testCommands: [], maxLinesPerCycle: DEFAULTS.maxLinesPerCycle, refactorSlack: DEFAULTS.refactorSlack, root: null }, null, 2)}\n`,
    );
    done.push(`wrote ${cfg}`);
  }
  const gi = join(root, ".gitignore");
  const cur = existsSync(gi) ? readFileSync(gi, "utf8") : "";
  if (!new RegExp(`^${STATE_DIR}/?$`, "m").test(cur)) {
    writeFileSync(gi, `${cur}${cur && !cur.endsWith("\n") ? "\n" : ""}${STATE_DIR}/\n`);
    done.push(`added ${STATE_DIR}/ to .gitignore`);
  }
  return done;
}
