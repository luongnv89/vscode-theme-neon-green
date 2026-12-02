import assert from 'node:assert/strict';
import test from 'node:test';
import fc from 'fast-check';

import { buildHtml } from '../scripts/landing/page.mjs';

// Property test for the ARIA bug fixed in e11ed7485ce0 (#14/#44, F-BUG-002):
// the mobile nav toggle advertised aria-controls="primary-nav" but the
// <nav class="topnav"> element carried no matching id, so the reference was
// broken. Property: whatever id the toggle points at must exist on the nav
// element in the same document.

const arbPkg = fc.record({
  displayName: fc.string({ minLength: 1 }),
  version: fc.string(),
  license: fc.string(),
  author: fc.record({ name: fc.string(), url: fc.string() }),
});

test('nav-toggle aria-controls always matches the nav element id (e11ed74/#14)', () => {
  fc.assert(
    fc.property(arbPkg, (pkg) => {
      const html = buildHtml({
        pkg,
        navHtml: '',
        contentHtml: '',
        css: '',
        repoUrl: 'https://example.com/repo',
        marketplaceUrl: 'https://example.com/item',
      });
      const nav = html.match(/<nav class="topnav" id="([^"]+)"/);
      const toggle = html.match(/aria-controls="([^"]+)"/);
      assert.ok(nav, 'nav element must carry an id');
      assert.ok(toggle, 'toggle must carry aria-controls');
      assert.equal(toggle[1], nav[1], 'aria-controls must reference the nav id');
      assert.ok(nav[1].length > 0);
    }),
    { seed: 0xe11ed74, numRuns: 100 },
  );
});

// Pinned reproducer from issue #14: before the fix the nav had no id at all.
test('pinned example: aria-controls="primary-nav" resolves to id="primary-nav" (e11ed74/#14)', () => {
  const html = buildHtml({
    pkg: { displayName: 'X', version: '1.0.0', license: 'MIT', author: { name: 'x', url: 'https://x.example' } },
    navHtml: '',
    contentHtml: '',
    css: '',
    repoUrl: 'https://example.com/repo',
    marketplaceUrl: 'https://example.com/item',
  });
  assert.ok(html.includes('<nav class="topnav" id="primary-nav"'));
  assert.ok(html.includes('aria-controls="primary-nav"'));
});
