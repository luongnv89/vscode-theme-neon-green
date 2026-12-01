import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PI_GENERATOR = join(REPO_ROOT, 'scripts', 'make-pi-themes.py');

// Property tests for the bugs fixed inside 0e8e4cfe37d4 (#4/#5), squashed as
// "fix(themes): pin terminal and git added colors to palette greens" and
// "correct bright terminal green and minimap added colors": the base theme's
// accent green shares source hexes with the terminal/git "added" slots, so the
// UI remap painted those slots in the palette *accent* (e.g. Aura purple).
// The fix pins them after the remap (fix_terminal_git_green) to the palette's
// diff/green color, uses ansiBGreen for bright terminal green on light
// palettes, and pins the minimap and overview-ruler added indicators.

const PY_AVAILABLE = (() => {
  const r = spawnSync('python3', ['--version'], { encoding: 'utf8' });
  return !r.error && r.status === 0;
})();
const SKIP = PY_AVAILABLE ? false : 'python3 not on PATH';

// Applies fix_terminal_git_green to each {colors, palette} case and returns the
// mutated colors dicts.
const DRIVER = `
import importlib.util
import json
import sys

spec = importlib.util.spec_from_file_location("pi_gen", sys.argv[1])
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

out = []
for case in json.load(sys.stdin):
    colors = case["colors"]
    mod.fix_terminal_git_green(colors, case["palette"])
    out.append(colors)
print(json.dumps(out))
`;

const THEME_LIST_DRIVER = `
import importlib.util
import json
import sys

spec = importlib.util.spec_from_file_location("pi_gen", sys.argv[1])
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
print(json.dumps(mod.THEME_LIST))
`;

const runPython = (driver, input) => {
  const r = spawnSync('python3', ['-c', driver, PI_GENERATOR], {
    input: input === undefined ? '' : JSON.stringify(input),
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  });
  if (r.error) throw r.error;
  assert.equal(r.status, 0, `python driver failed:\n${r.stderr}`);
  return JSON.parse(r.stdout);
};

const hex = fc
  .array(fc.constantFrom(...'0123456789abcdef'), { minLength: 6, maxLength: 6 })
  .map((digits) => `#${digits.join('')}`);

const ADDED_KEYS = [
  'terminal.ansiGreen',
  'editorGutter.addedBackground',
  'gitDecoration.addedResourceForeground',
];

// A dark palette has "green"; a light palette has "ansiBGreen" instead.
const arbPalette = fc
  .record({
    light: fc.boolean(),
    green: hex,
    accent: hex,
    accentSameAsGreen: fc.boolean(),
    diffAdd: fc.option(hex, { nil: undefined }),
    accentHi: fc.option(hex, { nil: undefined }),
  })
  .map(({ light, green, accent, accentSameAsGreen, diffAdd, accentHi }) => {
    const palette = light ? { ansiBGreen: green } : { green };
    palette.accent = accentSameAsGreen ? green.toUpperCase() : accent;
    if (diffAdd !== undefined) palette.diffAdd = diffAdd;
    if (accentHi !== undefined) palette.accentHi = accentHi;
    return palette;
  });

// The colors dict as the UI remap left it: stale values in every added slot,
// with the minimap and overview-ruler keys present or absent.
const arbColors = fc
  .record({
    stale: hex,
    minimap: fc.boolean(),
    ruler: fc.boolean(),
    other: hex,
  })
  .map(({ stale, minimap, ruler, other }) => {
    const colors = { 'editor.background': other, 'terminal.ansiBrightGreen': stale };
    for (const key of ADDED_KEYS) colors[key] = stale;
    if (minimap) colors['minimapGutter.addedBackground'] = stale;
    if (ruler) colors['editorOverviewRuler.addedForeground'] = `${stale}80`;
    return colors;
  });

const addedGreen = (palette) => palette.diffAdd || palette.green || palette.ansiBGreen;

test('added-green slots take the palette diff/green color, never the remapped value (0e8e4cf/#5)', { skip: SKIP }, () => {
  const cases = fc.sample(fc.record({ colors: arbColors, palette: arbPalette }), { seed: 0x0e8e4cf, numRuns: 200 });
  const results = runPython(DRIVER, cases);
  cases.forEach(({ colors, palette }, i) => {
    const got = results[i];
    const want = addedGreen(palette);
    for (const key of ADDED_KEYS) assert.equal(got[key], want, `${key} for ${JSON.stringify(palette)}`);
    assert.equal(
      got['minimapGutter.addedBackground'],
      'minimapGutter.addedBackground' in colors ? want : undefined,
      'minimap added indicator pinned only when the key exists',
    );
    assert.equal(
      got['editorOverviewRuler.addedForeground'],
      'editorOverviewRuler.addedForeground' in colors ? `${want}80` : undefined,
      'overview ruler added indicator pinned (with 80 alpha) only when the key exists',
    );
    assert.equal(got['editor.background'], colors['editor.background'], 'unrelated keys untouched');
  });
});

test('bright terminal green uses ansiBGreen on light palettes whose accent is not the green (0e8e4cf/#5)', { skip: SKIP }, () => {
  const cases = fc
    .sample(fc.record({ colors: arbColors, palette: arbPalette }), { seed: 0x0e8e4cf + 1, numRuns: 200 })
    .filter(({ palette }) => palette.ansiBGreen && palette.accent.toLowerCase() !== palette.ansiBGreen.toLowerCase());
  assert.ok(cases.length > 20, 'generator must produce light palettes');
  const results = runPython(DRIVER, cases);
  cases.forEach(({ palette }, i) => {
    assert.equal(results[i]['terminal.ansiBrightGreen'], palette.ansiBGreen);
  });
});

// Pinned reproducer: every shipped Pi-palette theme's added slots carry its
// palette diffAdd — Aura's terminal green was its purple accent before the fix.
test('pinned example: generated Pi themes pin added slots to the palette diffAdd (0e8e4cf/#5)', { skip: SKIP }, () => {
  const themes = runPython(THEME_LIST_DRIVER);
  assert.ok(themes.some((t) => t.file === 'aura-color-theme.json'));
  for (const theme of themes) {
    const { colors } = JSON.parse(readFileSync(join(REPO_ROOT, 'themes', theme.file), 'utf8'));
    for (const key of ADDED_KEYS) {
      assert.equal(colors[key], theme.palette.diffAdd, `${theme.file} ${key}`);
      if (theme.palette.accent !== theme.palette.diffAdd) {
        assert.notEqual(colors[key], theme.palette.accent, `${theme.file} ${key} must not be the accent`);
      }
    }
  }
});
