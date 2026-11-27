import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { enDictionary } from "../../i18n/en";
import { esDictionary } from "../../i18n/es";
import { ALL_PERMISSIONS } from "../permissions";
import { VOCABULARY_PRESETS } from "../customization";

function walkSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkSourceFiles(fullPath));
    } else if (/\.(ts|tsx)$/.test(entry.name) && !fullPath.includes("__tests__")) {
      results.push(fullPath);
    }
  }
  return results;
}

test("all referenced translation keys and permissions exist in both EN and ES dictionaries", () => {
  const srcRoot = path.resolve(process.cwd(), "src");
  const files = walkSourceFiles(srcRoot).filter((file) => !file.startsWith(path.join(srcRoot, "i18n")));
  const usedKeys = new Set<string>();
  const patterns = [
    /\bt\(\s*["']([a-zA-Z0-9_.-]+)["']/g,
    /\btp\(\s*["']([a-zA-Z0-9_.-]+)["']/g,
    /\btranslate\(\s*[a-zA-Z0-9_]+,\s*["']([a-zA-Z0-9_.-]+)["']/g,
    /\blabelKey:\s*["']([a-zA-Z0-9_.-]+)["']/g,
    /\btitleKey:\s*["']([a-zA-Z0-9_.-]+)["']/g,
  ];

  for (const file of files) {
    const content = fs.readFileSync(file, "utf8");
    for (const re of patterns) {
      let match: RegExpExecArray | null;
      while ((match = re.exec(content)) !== null) {
        if (match[1].includes(".")) {
          usedKeys.add(match[1]);
        }
      }
    }
  }

  for (const perm of ALL_PERMISSIONS) {
    usedKeys.add(perm.labelKey);
  }
  for (const preset of VOCABULARY_PRESETS) {
    usedKeys.add(preset.labelKey);
  }

  const missingInEn = [...usedKeys].filter((key) => !(key in enDictionary));
  const missingInEs = [...usedKeys].filter((key) => !(key in esDictionary));

  assert.deepEqual(missingInEn, [], `Missing keys in EN dictionary: ${missingInEn.join(", ")}`);
  assert.deepEqual(missingInEs, [], `Missing keys in ES dictionary: ${missingInEs.join(", ")}`);
});
