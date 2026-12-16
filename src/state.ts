import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { STATE_DIR } from "./config.ts";
import { fresh, type Session } from "./machine.ts";

export interface State {
  enabled: boolean;
  sessions: Record<string, Session>;
}

export const stateFile = (root: string): string => join(root, STATE_DIR, "state.json");

export class UnreadableState extends Error {}

export function load(root: string): State {
  const file = stateFile(root);
  if (!existsSync(file)) return { enabled: true, sessions: {} };
  try {
    const data = JSON.parse(readFileSync(file, "utf8")) as Partial<State>;
    return { enabled: data.enabled !== false, sessions: data.sessions ?? {} };
  } catch {
    throw new UnreadableState(`${file} is unreadable; treating the session as idle`);
  }
}

export function save(root: string, state: State): void {
  const file = stateFile(root);
  mkdirSync(join(root, STATE_DIR), { recursive: true });
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  writeFileSync(tmp, JSON.stringify(state, null, 2));
  renameSync(tmp, file);
  const ignore = join(root, STATE_DIR, ".gitignore");
  if (!existsSync(ignore)) writeFileSync(ignore, "*\n");
}

export function session(state: State, id: string): Session {
  return state.sessions[id] ?? fresh();
}

/** Load, apply a change, save. A damaged state file is replaced rather than blocking the agent forever. */
export function update(root: string, id: string, change: (s: Session) => Session): Session {
  let state: State;
  try {
    state = load(root);
  } catch {
    state = { enabled: true, sessions: {} };
  }
  const next = change(session(state, id));
  state.sessions[id] = next;
  save(root, state);
  return next;
}
