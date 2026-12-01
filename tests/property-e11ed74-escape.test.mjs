import assert from 'node:assert/strict';
import test from 'node:test';
import fc from 'fast-check';

import {
  escapeAttr,
  escapeHtml,
  sanitizeCssColor,
  sanitizeUrl,
  serializeJsonLd,
} from '../scripts/generate-landing.mjs';
import { buildHtml } from '../scripts/landing/page.mjs';

// Property tests for the escaping bug fixed in e11ed7485ce0 (#17/#44,
// F-BUG-003): theme colors and markdown attributes were interpolated raw into
// the generated page. The fix routes every interpolation through the
// sanitize/escape helpers. Properties below restate the documented contract
// of each helper and the page-level sink closure.

const decodeHtml = (s) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');

test('escapeHtml round-trips: decode(escape(s)) === s (e11ed74/#17)', () => {
  fc.assert(
    fc.property(fc.string(), (s) => {
      assert.equal(decodeHtml(escapeHtml(s)), s);
      assert.equal(decodeHtml(escapeAttr(s)), s);
    }),
    { seed: 0xe11ed74, numRuns: 200 },
  );
});

test('escapeHtml output contains no raw HTML-significant character (e11ed74/#17)', () => {
  fc.assert(
    fc.property(fc.string(), (s) => {
      // strip the five entities, then no & < > " ' may remain
      const stripped = escapeHtml(s)
        .replace(/&amp;|&lt;|&gt;|&quot;|&#39;/g, '');
      assert.ok(!/[&<>"']/.test(stripped), `raw significant char survived in ${JSON.stringify(escapeHtml(s))}`);
    }),
    { seed: 0xe11ed74, numRuns: 200 },
  );
});

test('sanitizeUrl collapses every non-allowlisted scheme to the fallback (e11ed74/#17)', () => {
  fc.assert(
    fc.property(fc.string(), (s) => {
      const got = sanitizeUrl(s);
      const collapsed = got.replace(/[\u0000-\u0020]+/g, '');
      const scheme = collapsed.match(/^([a-z][a-z0-9+.-]*):/i);
      if (scheme) assert.match(scheme[1], /^(?:https?|mailto)$/i, `disallowed scheme survived: ${got}`);
      // oracle: mirrors the documented allowlist
      const text = s.trim();
      const oracleCollapsed = text.replace(/[\u0000-\u0020]+/g, '');
      const oracleScheme = oracleCollapsed.match(/^([a-z][a-z0-9+.-]*):/i);
      const expected = !text || (oracleScheme && !/^(?:https?|mailto)$/i.test(oracleScheme[1])) ? '#' : text;
      assert.equal(got, expected);
    }),
    { seed: 0xe11ed74, numRuns: 200 },
  );
});

// Pinned reproducers of the dangerous schemes the allowlist must catch.
test('pinned examples: javascript:/data:/vbscript: URLs collapse (e11ed74/#17)', () => {
  for (const evil of ['javascript:alert(1)', 'java\tscript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'vbscript:msgbox(1)', 'JAVASCRIPT:alert(1)']) {
    assert.equal(sanitizeUrl(evil), '#', `${evil} must collapse`);
  }
  assert.equal(sanitizeUrl('https://example.com/x'), 'https://example.com/x');
  assert.equal(sanitizeUrl('/relative/path'), '/relative/path');
  assert.equal(sanitizeUrl('#fragment'), '#fragment');
});

test('sanitizeCssColor returns the value only inside the allowlist, else the fallback (e11ed74/#17)', () => {
  const hexRe = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
  const namedRe = /^[a-zA-Z]{3,20}$/;
  const functionalRe = /^(?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color)\(\s*[0-9a-zA-Z.,%\s/-]+\s*\)$/i;
  fc.assert(
    fc.property(fc.string(), fc.constantFrom('#000000', '#ff0000'), (s, fallback) => {
      const got = sanitizeCssColor(s, fallback);
      const text = s.trim();
      const allowed = hexRe.test(text) || namedRe.test(text) || functionalRe.test(text);
      assert.equal(got, allowed ? text : fallback);
      assert.ok(!/[;}<>"']/.test(got), `breakout char survived in CSS value: ${got}`);
    }),
    { seed: 0xe11ed74, numRuns: 200 },
  );
});

test('serializeJsonLd is parseable JSON with no raw < (e11ed74/#17)', () => {
  fc.assert(
    fc.property(fc.jsonValue(), (v) => {
      const out = serializeJsonLd(v);
      assert.ok(!out.includes('<'), 'raw < must be escaped so </script> cannot close the tag');
      assert.deepEqual(JSON.parse(out), v);
    }),
    { seed: 0xe11ed74, numRuns: 100 },
  );
});

// Page-level sink closure (F-BUG-003): a hostile displayName must never reach
// the <title> raw.
const arbPkg = fc.record({
  displayName: fc.string(),
  version: fc.string(),
  license: fc.string(),
  author: fc.record({ name: fc.string(), url: fc.string() }),
});

test('buildHtml escapes pkg.displayName inside <title> (e11ed74/#17)', () => {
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
      const m = html.match(/<title>([\s\S]*?)<\/title>/);
      assert.ok(m, 'title element present');
      assert.equal(m[1], escapeHtml(pkg.displayName));
    }),
    { seed: 0xe11ed74, numRuns: 100 },
  );
});

// Pinned reproducer: script injection via displayName.
test('pinned example: displayName with markup is escaped in the title (e11ed74/#17)', () => {
  const html = buildHtml({
    pkg: { displayName: '</title><script>alert(1)</script>', version: '1.0.0', license: 'MIT', author: { name: 'x', url: 'https://x.example' } },
    navHtml: '',
    contentHtml: '',
    css: '',
    repoUrl: 'https://example.com/repo',
    marketplaceUrl: 'https://example.com/item',
  });
  assert.ok(!html.includes('</title><script>alert(1)</script>'), 'raw injection must not appear');
  assert.ok(html.includes('<title>&lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt;</title>'));
});
