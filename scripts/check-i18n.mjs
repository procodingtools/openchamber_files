// Checks Files Pro i18n dictionaries for completeness.
// Verifies, for every locale in runtime LOCALES:
//   1. its panel/i18n/<locale>.ts file exists and exports a dict,
//   2. its keys exactly match en.ts (reports missing + extra),
//   3. every value is non-empty,
//   4. {placeholders} in each value match the English baseline,
//   5. panel/i18n/index.ts and status/main.ts wire every locale.
// Values identical to English are listed as warnings only
// ("Zip", "SHA-256", "Git: {status}" are legitimately the same).
// Exit 0 when clean, 1 with a failure list otherwise.
// Run: bun scripts/check-i18n.mjs

import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "panel", "i18n");

const failures = [];
const warnings = [];

function fail(msg) { failures.push(msg); }
function warn(msg) { warnings.push(msg); }

// locale -> dict file (filename equals the locale code)
const runtime = readFileSync(join(dir, "runtime.ts"), "utf8");
const localesMatch = runtime.match(/export const LOCALES[^=]*=\s*\[(.*?)\]/s);
if (!localesMatch) { console.error("FATAL: LOCALES not found in runtime.ts"); process.exit(2); }
const LOCALES = [...localesMatch[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
if (!LOCALES.includes("en")) fail("runtime LOCALES is missing \"en\"");

// parse "key": "value" pairs (values may contain \\ escapes)
function parseDict(file) {
  const src = readFileSync(file, "utf8");
  const entries = new Map();
  const re = /"((?:[^"\\]|\\.)*)": "((?:[^"\\]|\\.)*)"/g;
  let m;
  while ((m = re.exec(src))) entries.set(m[1], m[2]);
  return entries;
}

function placeholders(s) {
  return new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]));
}

const enFile = join(dir, "en.ts");
if (!existsSync(enFile)) { console.error("FATAL: panel/i18n/en.ts missing"); process.exit(2); }
const en = parseDict(enFile);
console.log(`baseline en.ts: ${en.size} keys | locales: ${LOCALES.join(" ")}`);

for (const loc of LOCALES) {
  if (loc === "en") continue;
  const file = join(dir, `${loc}.ts`);
  if (!existsSync(file)) { fail(`${loc}: file panel/i18n/${loc}.ts is missing`); continue; }
  const d = parseDict(file);
  if (d.size === 0) { fail(`${loc}: no entries parsed from ${loc}.ts (wrong export shape?)`); continue; }
  const missing = [...en.keys()].filter((k) => !d.has(k));
  const extra = [...d.keys()].filter((k) => !en.has(k));
  if (missing.length) fail(`${loc}: missing ${missing.length} keys: ${missing.slice(0, 10).join(", ")}${missing.length > 10 ? " …" : ""}`);
  if (extra.length) fail(`${loc}: ${extra.length} extra keys not in en: ${extra.slice(0, 10).join(", ")}${extra.length > 10 ? " …" : ""}`);
  let empty = 0, same = 0;
  const phBad = [];
  for (const [k, v] of d) {
    if (!en.has(k)) continue;
    if (v === "") { empty++; continue; }
    const a = placeholders(en.get(k)), b = placeholders(v);
    if (a.size !== b.size || [...a].some((x) => !b.has(x))) phBad.push(k);
    if (v === en.get(k)) same++;
  }
  if (empty) fail(`${loc}: ${empty} empty values`);
  if (phBad.length) fail(`${loc}: ${phBad.length} placeholder mismatches vs en: ${phBad.slice(0, 10).join(", ")}${phBad.length > 10 ? " …" : ""}`);
  console.log(`  ${loc}: keys=${d.size} missing=${missing.length} extra=${extra.length} empty=${empty} placeholderMismatches=${phBad.length} sameAsEn=${same}`);
  if (same) warn(`${loc}: ${same} values identical to English (spot-check they are legitimately untranslatable)`);
}

// wiring: index.ts + status/main.ts must cover every locale
for (const [file, label] of [[join(dir, "index.ts"), "panel/i18n/index.ts"], [join(root, "status", "main.ts"), "status/main.ts"]]) {
  if (!existsSync(file)) { fail(`${label} is missing`); continue; }
  const src = readFileSync(file, "utf8");
  const absent = LOCALES.filter((l) => !src.includes(l === "en" ? "dictEn" : l));
  if (absent.length) fail(`${label} does not reference: ${absent.join(", ")}`);
}

// every dict file must export exactly one dictX const
for (const f of readdirSync(dir).filter((f) => f.endsWith(".ts") && !["en.ts", "index.ts", "runtime.ts"].includes(f))) {
  const src = readFileSync(join(dir, f), "utf8");
  const exports = [...src.matchAll(/export const (dict\w*)/g)].map((m) => m[1]);
  if (exports.length !== 1) fail(`panel/i18n/${f}: expected 1 dict export, found ${exports.length}`);
}

console.log("");
for (const w of warnings) console.log(`WARN: ${  w}`);
if (failures.length) {
  console.log("");
  for (const f of failures) console.log(`FAIL: ${  f}`);
  console.log(`\ncheck-i18n: ${failures.length} problem(s)`);
  process.exit(1);
}
console.log(`check-i18n: OK — ${LOCALES.length} locales, ${en.size} keys each`);
