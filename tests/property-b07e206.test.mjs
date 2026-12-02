import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Property tests for the bug fixed in b07e2067b117 (#29/#46): leftover
// unmapped base hexes were only a printed WARNING with exit code 0, so a
// palette gap shipped silently. The fix added the leftover-hex gate —
// generators now exit non-zero when any base-theme hex survives the remap.

const DRIVER = `
import importlib.util
import json
import sys

spec = importlib.util.spec_from_file_location("module_under_test", sys.argv[1])
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

results = []
for call in json.load(sys.stdin):
    results.append(getattr(mod, call["fn"])(*call["args"]))
print(json.dumps(results))
`;

function callPython(scriptRel, calls) {
  const r = spawnSync('python3', ['-c', DRIVER, join(REPO_ROOT, scriptRel)], {
    input: JSON.stringify(calls),
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  });
  if (r.error) throw r.error;
  assert.equal(r.status, 0, `python driver failed for ${scriptRel}:\n${r.stderr}`);
  return JSON.parse(r.stdout);
}

// Drives a generator's real main() with every repo path redirected into a temp
// dir, so the leftover-hex exit gate is exercised without touching real themes.
const MAIN_DRIVER = `
import importlib.util
import json
import sys
import tempfile
from pathlib import Path

spec = importlib.util.spec_from_file_location("generator_under_test", sys.argv[1])
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

cfg = json.load(sys.stdin)
tmp = Path(tempfile.mkdtemp())
src = tmp / "base.json"
src.write_text(json.dumps(cfg["source"]) + "\\n")

mod.THEMES = tmp
mod.DARK_BASE = src
mod.LIGHT_BASE = src
palette = {slot: "#112233" for slot in set(mod.DARK_UI) | set(mod.DARK_SYN)}
mod.THEME_LIST = [{
    "name": "Fixture — Dark",
    "file": "fixture-color-theme.json",
    "base": "dark",
    "palette": palette,
}]

mod.main()
`;

function runPiMain(source) {
  return spawnSync('python3', ['-c', MAIN_DRIVER, join(REPO_ROOT, 'scripts/make-pi-themes.py')], {
    input: JSON.stringify({ source }),
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  });
}

// JS oracle mirroring the documented contract: sorted, lowercased 7-char base
// hexes present in the text but absent from the allowed set.
const oracleLeftover = (text, allowed) => {
  const found = new Set((text.match(/#[0-9a-fA-F]{6}/g) ?? []).map((h) => h.toLowerCase()));
  const allowedSet = new Set(allowed.map((a) => String(a).toLowerCase()));
  return [...found].filter((h) => !allowedSet.has(h)).sort();
};

const arbHex = fc.stringMatching(/^[0-9a-f]{6}$/).map((h) => `#${h}`);
const arbHex8 = fc.stringMatching(/^[0-9a-f]{8}$/).map((h) => `#${h}`);

test('leftover_hexes reports exactly the unmapped base hexes (b07e206/#29)', () => {
  const allowedLists = fc.array(fc.oneof(arbHex, arbHex8), { maxLength: 12 });
  // sample all cases up front (fixed seed keeps it deterministic), then batch
  // them into a single python process instead of one spawn per case
  const cases = fc.sample(fc.tuple(fc.string(), allowedLists), { seed: 0xb07e206, numRuns: 60 });
  const calls = cases.map(([text, allowed]) => ({ fn: 'leftover_hexes', args: [text, allowed] }));
  const got = callPython('scripts/hex_remap.py', calls);
  cases.forEach(([text, allowed], i) => {
    assert.deepEqual(got[i], oracleLeftover(text, allowed), `case ${i}: text=${JSON.stringify(text)}`);
  });
});

test('walk with a complete table leaves no leftovers; one unmapped hex is caught (b07e206/#29)', () => {
  const cases = fc
    .sample(fc.tuple(arbHex, arbHex), { seed: 0xb07e206, numRuns: 60 })
    .filter(([mapped, unmapped]) => mapped.toLowerCase() !== unmapped.toLowerCase());
  const walkCalls = cases.map(([mapped, unmapped]) => ({
    fn: 'walk',
    args: [
      { name: 'Fixture', colors: { 'editor.background': mapped, 'panel.background': unmapped }, tokenColors: [] },
      { [mapped]: '#aabbcc' },
    ],
  }));
  const walked = callPython('scripts/hex_remap.py', walkCalls);
  const leftoverCalls = walked.map((w) => ({
    fn: 'leftover_hexes',
    args: [JSON.stringify(w), ['#aabbcc']],
  }));
  const leftovers = callPython('scripts/hex_remap.py', leftoverCalls);
  cases.forEach(([mapped, unmapped], i) => {
    assert.deepEqual(leftovers[i], [unmapped.toLowerCase()], `case ${i}: exactly the unmapped hex survives and is reported`);
  });
});

// Error semantics of the gate itself: an unmapped base hex must make the
// generator exit non-zero (pre-fix it printed a WARNING and exited 0).
test('generator exits non-zero when a base hex survives the remap (b07e206/#29)', () => {
  const sabotaged = {
    name: 'Fixture',
    colors: { 'editor.background': '#0e0e1a', 'panel.background': '#010203' },
    tokenColors: [],
  };
  const r = runPiMain(sabotaged);
  if (r.error) throw r.error;
  assert.notEqual(r.status, 0, `leftover hex must fail the run, got exit 0. output:\n${r.stdout}\n${r.stderr}`);
  assert.match(`${r.stdout}\n${r.stderr}`, /leftover/i);
});

// Positive control: fully mapped input exits 0, so the gate is not just
// "always fail".
test('generator exits 0 when every base hex maps (b07e206/#29)', () => {
  const clean = {
    name: 'Fixture',
    colors: { 'editor.background': '#0e0e1a' },
    tokenColors: [],
  };
  const r = runPiMain(clean);
  if (r.error) throw r.error;
  assert.equal(r.status, 0, `clean input must pass. output:\n${r.stdout}\n${r.stderr}`);
});
