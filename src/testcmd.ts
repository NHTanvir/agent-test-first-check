const TABLE: RegExp[] = [
  /\bpytest\b/,
  /\bpython3?\s+-m\s+(?:pytest|unittest)\b/,
  /\bmanage\.py\s+test\b/,
  /\btox\b/,
  /\bvitest\b/,
  /\bjest\b/,
  /\bmocha\b/,
  /\bgo\s+test\b/,
  /\bcargo\s+(?:test|nextest)\b/,
  /\bdotnet\s+test\b/,
  /\brspec\b/,
  /\bphpunit\b/,
  /\bmvn\s+(?:\S+\s+)*test\b/,
  /\bgradle[w]?\s+(?:\S+\s+)*test\b/,
  /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?test\b/,
  /\bmake\s+test\b/,
  /\buv\s+run\s+pytest\b/,
];

export const WRAPPER = "agent-test-first-check run";

export function isTestCommand(command: string, extra: string[] = []): boolean {
  if (command.includes(WRAPPER)) return false;
  const parts = command.split(/&&|\|\||;|\n/);
  return parts.some((p) => TABLE.some((re) => re.test(p)) || extra.some((e) => new RegExp(e).test(p.trim())));
}

export function wrap(command: string, session: string, root: string): string {
  const b64 = Buffer.from(command, "utf8").toString("base64");
  return `${WRAPPER} --session ${session.replace(/[^\w.-]/g, "_")} --root ${JSON.stringify(root)} --b64 ${b64}`;
}

export const unwrap = (b64: string): string => Buffer.from(b64, "base64").toString("utf8");

const NO_TESTS = [
  /no tests (?:ran|found)/i,
  /collected 0 items/i,
  /\bran 0 tests\b/i,
  /no test files/i,
  /no tests? to run/i,
  /0 tests? (?:passed|found)/i,
  /no tests were run/i,
  /No test suite found/i,
];
export const noTests = (output: string, exit: number): boolean =>
  exit === 5 || NO_TESTS.some((re) => re.test(output));
