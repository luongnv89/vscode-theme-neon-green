import assert from 'node:assert/strict';
import test from 'node:test';

import { normalizeLang } from '../scripts/landing/highlight.mjs';

// Pins every branch of normalizeLang (fence-lang alias resolution) so a
// refactor of its lookup cannot change which Shiki grammar a fence gets.
const EXPECTED = {
  ts: 'ts', typescript: 'ts', TypeScript: 'ts',
  js: 'js', javascript: 'js', JS: 'js',
  py: 'python', python: 'python',
  rs: 'rust', rust: 'rust',
  sh: 'bash', bash: 'bash', shell: 'bash', zsh: 'bash', ZSH: 'bash',
  json: 'json', JSON: 'json',
  md: 'markdown', markdown: 'markdown',
  html: 'html', css: 'css',
  go: 'go', Text: 'text', yaml: 'yaml',
  // object-prototype names must pass through as plain strings
  constructor: 'constructor', toString: 'tostring', ['__proto__']: '__proto__', hasOwnProperty: 'hasownproperty',
};

test('normalizeLang resolves every alias and passes unknown langs through lowercased', () => {
  for (const [input, want] of Object.entries(EXPECTED)) {
    assert.equal(normalizeLang(input), want, `normalizeLang(${JSON.stringify(input)})`);
  }
});

test('normalizeLang maps empty or missing langs to text', () => {
  for (const input of ['', undefined, null]) {
    assert.equal(normalizeLang(input), 'text');
  }
});
