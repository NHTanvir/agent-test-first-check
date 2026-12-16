import { classify } from "./classify.ts";
import { type Config, findRoot, loadConfig } from "./config.ts";
import { editsOf, shellWrites } from "./lines.ts";
import { onRun, onSourceEdit, onTestEdit } from "./machine.ts";
import { load, session, update } from "./state.ts";
import { isTestCommand, noTests, wrap } from "./testcmd.ts";

export type Agent = "claude" | "codex" | "gemini";
export type Event = "pre" | "post" | "prompt";

const GEMINI: Record<string, string> = {
  run_shell_command: "Bash",
  write_file: "Write",
  replace: "Edit",
  read_file: "Read",
};

interface Input {
  cwd?: string;
  session_id?: string;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
  tool_response?: unknown;
  prompt?: string;
}

export interface Result {
  stdout: string | null;
}

const deny = (agent: Agent, reason: string): Result => ({
  stdout: JSON.stringify(
    agent === "gemini"
      ? { decision: "deny", reason }
      : {
          hookSpecificOutput: {
            hookEventName: "PreToolUse",
            permissionDecision: "deny",
            permissionDecisionReason: reason,
          },
        },
  ),
});

const rewrite = (agent: Agent, original: Record<string, unknown>, command: string): Result => ({
  stdout: JSON.stringify(
    agent === "gemini"
      ? { hookSpecificOutput: { hookEventName: "BeforeTool", tool_input: { command } } }
      : { hookSpecificOutput: { hookEventName: "PreToolUse", updatedInput: { ...original, command } } },
  ),
});

const failed = (response: unknown): number | null => {
  if (typeof response !== "object" || response === null) return null;
  const r = response as Record<string, unknown>;
  for (const k of ["exit_code", "exitCode", "returncode"])
    if (typeof r[k] === "number") return r[k] as number;
  if (r.is_error === true || r.isError === true || (typeof r.error === "string" && r.error)) return 1;
  return null;
};

/** One hook call. Unreadable input or state never blocks the agent, except that source edits need a red test. */
export function runHook(agent: Agent, event: Event, raw: string, fallbackCwd: string): Result {
  const input = (raw.trim() ? JSON.parse(raw) : {}) as Input;
  const root = findRoot(input.cwd ?? fallbackCwd);
  const config: Config = loadConfig(root);
  const id = input.session_id ?? "default";

  if (event === "prompt") {
    const text = (input.prompt ?? "").trim().toLowerCase();
    if (text !== "test-first off" && text !== "test-first on") return { stdout: null };
    const enabled = text === "test-first on";
    update(root, id, (s) => s);
    const state = load(root);
    state.enabled = enabled;
    return finishToggle(agent, root, state, enabled);
  }

  const tool =
    agent === "gemini" ? (GEMINI[input.tool_name ?? ""] ?? input.tool_name ?? "") : (input.tool_name ?? "");
  const toolInput = input.tool_input ?? {};
  const command = typeof toolInput.command === "string" ? toolInput.command : undefined;
  const isShell = tool === "Bash" || (agent === "codex" && /shell|exec/i.test(tool));

  if (event === "post") {
    if (isShell && command && isTestCommand(command, config.testCommands)) {
      const exit = failed(input.tool_response);
      if (exit !== null)
        update(root, id, (s) =>
          onRun(s, {
            cmd: command,
            exit,
            at: new Date().toISOString(),
            noTests: noTests(JSON.stringify(input.tool_response), exit),
          }),
        );
    }
    return { stdout: null };
  }

  let enabled = true;
  try {
    enabled = load(root).enabled;
  } catch {
    enabled = true;
  }
  if (!enabled)
    return isShell && command && isTestCommand(command, config.testCommands)
      ? rewrite(agent, toolInput, wrap(command, id, root))
      : { stdout: null };

  const targets: { path: string; net: number }[] = [...editsOf(root, tool, toolInput)];
  if (isShell && command)
    for (const p of shellWrites(command))
      if (!targets.some((t) => t.path === p)) targets.push({ path: p, net: 1 });
  let current = (() => {
    try {
      return session(load(root), id);
    } catch {
      return session({ enabled: true, sessions: {} }, id);
    }
  })();
  const testCmd = config.testCommands[0] ?? "the project's test command";
  for (const t of targets) {
    const kind = classify(root, t.path, config);
    if (kind === "protected")
      return deny(
        agent,
        "The .agent-test-first folder and config are the user's controls and cannot be changed by the agent. Ask the user to run `test-first off` if you need the guard paused.",
      );
    if (kind === "test") current = onTestEdit(current);
    else if (kind === "source") {
      const v = onSourceEdit(current, t.net, config, testCmd);
      if (!v.allow) return deny(agent, v.reason);
      current = v.session;
    }
  }
  update(root, id, () => current);
  if (isShell && command && isTestCommand(command, config.testCommands))
    return rewrite(agent, toolInput, wrap(command, id, root));
  return { stdout: null };
}

import { save } from "./state.ts";

function finishToggle(agent: Agent, root: string, state: ReturnType<typeof load>, enabled: boolean): Result {
  save(root, state);
  const reason = `test-first is now ${enabled ? "on" : "off"} (this message was not sent to the model).`;
  return {
    stdout: JSON.stringify(agent === "gemini" ? { decision: "deny", reason } : { decision: "block", reason }),
  };
}
