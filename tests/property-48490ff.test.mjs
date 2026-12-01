import assert from 'node:assert/strict';
import test from 'node:test';
import fc from 'fast-check';

import { contributedThemes, escapeHtml } from '../scripts/generate-landing.mjs';
import { buildVariantCards, collectionFamily, shortVariantLabel } from '../scripts/landing/sections.mjs';

// Property tests for the bug fixed in 48490ff6ab2e (#24/#52): the landing
// variant grid was driven by a hardcoded THEME_FILES list and filename
// if-chains, so a theme registered only in package.json contributes.themes
// never got a card and labels could drift from the registry. The fix drives
// cards from contributes.themes — the same registry VS Code reads.

const arbThemeEntry = fc.record({
  label: fc.string({ minLength: 1 }),
  uiTheme: fc.constantFrom('vs', 'vs-dark', 'hc'),
  path: fc
    .string({ minLength: 1 })
    .map((p) => `./themes/${p.replace(/^[/\\]+/, '').replace(/\.json$/, '')}.json`),
});

const arbPkg = fc.record({
  contributes: fc.record({
    themes: fc.array(arbThemeEntry, { minLength: 1, maxLength: 20 }),
  }),
});

test('contributedThemes mirrors contributes.themes one-to-one, in order (48490ff/#24)', () => {
  fc.assert(
    fc.property(arbPkg, (pkg) => {
      const refs = contributedThemes(pkg);
      assert.equal(refs.length, pkg.contributes.themes.length);
      for (let i = 0; i < refs.length; i++) {
        assert.equal(refs[i].label, pkg.contributes.themes[i].label);
        assert.equal(refs[i].uiTheme, pkg.contributes.themes[i].uiTheme);
        assert.ok(!refs[i].sourcePath.startsWith('./'), 'leading ./ must be stripped');
        assert.ok(refs[i].sourcePath.endsWith('.json'));
      }
    }),
    { seed: 0x48490ff, numRuns: 100 },
  );
});

// Pinned reproducer: a registry-only theme (absent from any hardcoded list)
// must still surface — this is the input class the old THEME_FILES missed.
test('pinned example: a contributes.themes-only theme is not dropped (48490ff/#24)', () => {
  const pkg = {
    contributes: {
      themes: [{ label: 'Brand New — Dark', uiTheme: 'vs-dark', path: './themes/brand-new.json' }],
    },
  };
  assert.deepEqual(contributedThemes(pkg), [
    { sourcePath: 'themes/brand-new.json', label: 'Brand New — Dark', uiTheme: 'vs-dark' },
  ]);
});

const arbTheme = fc.record({
  label: fc.string({ minLength: 1 }),
  name: fc.string(),
  colors: fc.constant({}),
});

test('buildVariantCards emits exactly one card per theme, headed by the family-stripped label (48490ff/#24)', () => {
  fc.assert(
    fc.property(fc.array(arbTheme, { minLength: 1, maxLength: 20 }), (themes) => {
      const html = buildVariantCards(themes);
      const cards = html.match(/class="variant-card"/g) ?? [];
      assert.equal(cards.length, themes.length, 'one card per registered theme, never per filename heuristic');
      const family = collectionFamily(themes);
      for (const theme of themes) {
        const label = theme.label ?? theme.name ?? '';
        const heading = escapeHtml(shortVariantLabel(label, family));
        assert.ok(html.includes(`<h3>${heading}</h3>`), `card heading must come from the label, got ${heading}`);
      }
    }),
    { seed: 0x48490ff, numRuns: 100 },
  );
});
