import { isAbsolute, relative, resolve } from "node:path";
import { CONFIG_FILE, type Config, STATE_DIR } from "./config.ts";

export function globToRegExp(glob: string): RegExp {
  let src = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob.charAt(i);
    if (c === "*") {
      if (glob.charAt(i + 1) === "*") {
        const slash = glob.charAt(i + 2) === "/";
        src += slash ? "(?:.*/)?" : ".*";
        i += slash ? 2 : 1;
      } else src += "[^/]*";
    } else if (c === "?") src += "[^/]";
    else src += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${src}$`);
}

const CODE =
  /\.(py|js|jsx|ts|tsx|mjs|cjs|go|rs|java|kt|cs|rb|php|c|h|cc|cpp|hpp|swift|scala|vue|svelte|sql|sh)$/i;

export type Kind = "test" | "source" | "ignored" | "protected" | "outside";

export function relPath(root: string, file: string): string | null {
  const abs = isAbsolute(file) ? file : resolve(root, file);
  const rel = relative(root, abs).split("\\").join("/");
  return rel.startsWith("..") || isAbsolute(rel) ? null : rel;
}

export function classify(root: string, file: string, config: Config): Kind {
  const rel = relPath(root, file);
  if (rel === null) return "outside";
  if (rel === CONFIG_FILE || rel === STATE_DIR || rel.startsWith(`${STATE_DIR}/`)) return "protected";
  if (config.ignore.some((g) => globToRegExp(g).test(rel))) return "ignored";
  if (config.testGlobs.some((g) => globToRegExp(g).test(rel))) return "test";
  if (config.sourceGlobs.length)
    return config.sourceGlobs.some((g) => globToRegExp(g).test(rel)) ? "source" : "ignored";
  return CODE.test(rel) ? "source" : "ignored";
}
