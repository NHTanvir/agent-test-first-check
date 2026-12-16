import type { Config } from "./config.ts";

export type Phase = "idle" | "red" | "green";

export interface Session {
  phase: Phase;
  testChanged: boolean;
  lastRun: { cmd: string; exit: number; at: string; noTests: boolean } | null;
  linesThisCycle: number;
}

export const fresh = (): Session => ({ phase: "idle", testChanged: false, lastRun: null, linesThisCycle: 0 });

export type Verdict = { allow: true; session: Session } | { allow: false; reason: string };

/** A test file was edited: that is always allowed and arms the next failing run. */
export function onTestEdit(s: Session): Session {
  return { ...s, testChanged: true };
}

/** Record a finished test run. A run that found no tests changes nothing. */
export function onRun(s: Session, run: { cmd: string; exit: number; at: string; noTests: boolean }): Session {
  const next = { ...s, lastRun: run };
  if (run.noTests) return next;
  if (run.exit === 0) return { ...next, phase: "green", testChanged: false, linesThisCycle: 0 };
  if (s.testChanged) return { ...next, phase: "red", linesThisCycle: 0 };
  return next;
}

const nextStep = (testCmd: string): string =>
  `Next: add one test in the closest test file, run ${testCmd}, and see it fail.`;

/** May this source edit happen? Returns the new state or a reason that names the next legal step. */
export function onSourceEdit(
  s: Session,
  net: number,
  config: Config,
  testCmd = "the project's test command",
): Verdict {
  const add = Math.max(net, 0);
  if (add === 0) return { allow: true, session: s };
  if (s.phase === "red") {
    const total = s.linesThisCycle + add;
    if (total > config.maxLinesPerCycle)
      return {
        allow: false,
        reason: `This cycle has added ${s.linesThisCycle} lines and this edit adds ${add} more, over the budget of ${config.maxLinesPerCycle}. Next: run ${testCmd} and get it to pass, then add the next failing test.`,
      };
    return { allow: true, session: { ...s, linesThisCycle: total } };
  }
  if (s.phase === "green") {
    const total = s.linesThisCycle + add;
    if (total > config.refactorSlack)
      return {
        allow: false,
        reason: `The tests are green, so source may grow by at most ${config.refactorSlack} net lines (refactoring). ${nextStep(testCmd)}`,
      };
    return { allow: true, session: { ...s, linesThisCycle: total } };
  }
  return { allow: false, reason: `No failing test observed since the last green run. ${nextStep(testCmd)}` };
}
