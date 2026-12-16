import { spawn } from "node:child_process";
import { loadConfig } from "./config.ts";
import { onRun } from "./machine.ts";
import { update } from "./state.ts";
import { noTests, unwrap } from "./testcmd.ts";

/** Run the original test command, pass its output and exit code through, and record the result. */
export function runWrapped(b64: string, sessionId: string, root: string): Promise<number> {
  const cmd = unwrap(b64);
  const shell = process.platform === "win32" ? ["cmd", ["/d", "/s", "/c", cmd]] : ["sh", ["-c", cmd]];
  loadConfig(root);
  return new Promise((resolve) => {
    const child = spawn(shell[0] as string, shell[1] as string[], {
      cwd: process.cwd(),
      stdio: ["inherit", "pipe", "pipe"],
    });
    let tail = "";
    const keep = (chunk: Buffer): void => {
      tail = (tail + chunk.toString()).slice(-20_000);
    };
    child.stdout.on("data", (c: Buffer) => {
      process.stdout.write(c);
      keep(c);
    });
    child.stderr.on("data", (c: Buffer) => {
      process.stderr.write(c);
      keep(c);
    });
    child.on("error", () => resolve(127));
    child.on("close", (code, signal) => {
      const exit = code ?? (signal ? 128 : 1);
      try {
        update(root, sessionId, (s) =>
          onRun(s, { cmd, exit, at: new Date().toISOString(), noTests: noTests(tail, exit) }),
        );
      } catch {
        // recording must never change the command's own exit code
      }
      resolve(exit);
    });
  });
}
