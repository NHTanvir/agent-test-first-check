import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";

export interface Edit {
  path: string;
  /** Net lines added (negative when the edit removes lines). */
  net: number;
}

const count = (s: unknown): number =>
  typeof s === "string" && s.length ? s.replace(/\n$/, "").split("\n").length : 0;

const fileLines = (root: string, p: string): number => {
  const abs = isAbsolute(p) ? p : resolve(root, p);
  try {
    return existsSync(abs) ? count(readFileSync(abs, "utf8")) : 0;
  } catch {
    return 0;
  }
};

const pathOf = (input: Record<string, unknown>): string | undefined => {
  for (const k of ["file_path", "path", "filePath", "absolute_path", "notebook_path", "target_file"])
    if (typeof input[k] === "string") return input[k] as string;
  return undefined;
};

/** Net added lines for the file-editing tools of each agent and for MCP tools with a path argument. */
export function editsOf(root: string, tool: string, input: Record<string, unknown>): Edit[] {
  const path = pathOf(input);
  if (tool === "Edit" || tool === "replace")
    return path ? [{ path, net: count(input.new_string) - count(input.old_string) }] : [];
  if (tool === "MultiEdit")
    return path && Array.isArray(input.edits)
      ? [
          {
            path,
            net: (input.edits as Record<string, unknown>[]).reduce(
              (n, e) => n + count(e.new_string) - count(e.old_string),
              0,
            ),
          },
        ]
      : [];
  if (tool === "Write" || tool === "write_file")
    return path ? [{ path, net: count(input.content) - fileLines(root, path) }] : [];
  if (tool === "NotebookEdit") return path ? [{ path, net: count(input.new_source) }] : [];
  if (tool === "apply_patch") {
    const patch = String(input.command ?? input.input ?? input.patch ?? "");
    const edits: Edit[] = [];
    let current: Edit | null = null;
    for (const line of patch.split("\n")) {
      const m = /^\*\*\* (?:Update|Add|Delete) File: (.+)$/.exec(line);
      if (m) {
        current = { path: (m[1] as string).trim(), net: 0 };
        edits.push(current);
      } else if (current && line.startsWith("+") && !line.startsWith("+++")) current.net += 1;
      else if (current && line.startsWith("-") && !line.startsWith("---")) current.net -= 1;
    }
    return edits;
  }
  if (tool.startsWith("mcp__") && path && /write|edit|create|update|patch|replace|insert|append/i.test(tool))
    return [{ path, net: Math.max(count(input.content ?? input.text ?? input.new_string), 1) }];
  return [];
}

/** Files a shell command writes to: redirections, tee, sed -i, cp/mv destinations, dd of=. */
export function shellWrites(command: string): string[] {
  const out = new Set<string>();
  const clean = (p: string): string => p.replace(/^["']|["']$/g, "");
  for (const m of command.matchAll(/(?:^|[^<>&0-9])\d?>{1,2}\|?\s*([^\s;&|<>()]+)/g))
    if (!/^&?\d$|^\/dev\/(null|stderr|stdout)$/.test(m[1] as string)) out.add(clean(m[1] as string));
  for (const seg of command.split(/&&|\|\||;|\n|\|/)) {
    const w = (seg.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map(clean).filter((x) => !/^\w+=/.test(x));
    const tool = w[0]?.split("/").pop();
    const args = w.slice(1).filter((a) => !a.startsWith("-"));
    if (tool === "tee") for (const a of args) out.add(a);
    else if (tool === "sed" && w.some((a) => /^-[a-zA-Z]*i/.test(a) || a === "--in-place")) {
      const last = args[args.length - 1];
      if (last) out.add(last);
    } else if ((tool === "cp" || tool === "mv" || tool === "install") && args.length >= 2)
      out.add(args[args.length - 1] as string);
    else if (tool === "dd") {
      for (const a of w) if (a.startsWith("of=")) out.add(a.slice(3));
    } else if (tool === "rm" || tool === "truncate") {
      for (const a of args) out.add(a);
    }
  }
  return [...out];
}
