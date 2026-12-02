// Shiki highlighter setup and the marked renderer plumbing — moved verbatim
// from generate-landing.mjs's buildPage.

import { marked } from 'marked';
import { createHighlighter } from 'shiki';

import { escapeAttr, sanitizeUrl, slugify } from './sanitize.mjs';

// Registering 'text' also covers its aliases (txt, plain, plaintext); a fence
// lang outside this set falls back to 'text' in the code renderer below.
const SHIKI_LANGS = ['text', 'bash', 'ts', 'python', 'rust', 'json'];

const LANG_ALIASES = new Map(Object.entries({
  typescript: 'ts', javascript: 'js', py: 'python', rs: 'rust',
  sh: 'bash', shell: 'bash', zsh: 'bash', md: 'markdown',
}));

const normalizeLang = (lang) => {
  if (!lang) return 'text';
  const value = lang.toLowerCase();
  return LANG_ALIASES.get(value) ?? value;
};

// Only `darkTheme` is ever rendered (renderMarkdown's themeName), so the
// highlighter loads that single theme instead of the whole collection.
export const createLandingHighlighter = (theme) =>
  createHighlighter({
    themes: [{ ...theme }],
    langs: SHIKI_LANGS,
  });

export { normalizeLang, SHIKI_LANGS };

export const renderMarkdown = async (markdown, { highlighter, themeName }) => {
  marked.use({
    gfm: true,
    breaks: false,
    renderer: {
      heading(token) {
        const text = this.parser.parseInline(token.tokens);
        const raw = token.text || text.replace(/<[^>]+>/g, '');
        const id = slugify(raw);
        return `<h${token.depth} id="${escapeAttr(id)}">${text}</h${token.depth}>`;
      },
      code(token) {
        const lang = normalizeLang(token.lang);
        const code = token.text.replace(/\n$/, '');
        try {
          return highlighter.codeToHtml(code, {
            lang,
            theme: themeName,
          });
        } catch {
          return highlighter.codeToHtml(code, {
            lang: 'text',
            theme: themeName,
          });
        }
      },
      link(token) {
        const title = token.title ? ` title="${escapeAttr(token.title)}"` : '';
        const href = sanitizeUrl(token.href || '#');
        const text = this.parser.parseInline(token.tokens);
        const external = /^https?:\/\//.test(href);
        const target = external ? ' target="_blank" rel="noreferrer"' : '';
        return `<a href="${escapeAttr(href)}"${title}${target}>${text}</a>`;
      },
      image: (() => {
        let imageIndex = 0;
        return (token) => {
          const title = token.title ? ` title="${escapeAttr(token.title)}"` : '';
          const alt = token.text || '';
          const href = sanitizeUrl(token.href || '');
          const isFirst = imageIndex === 0;
          imageIndex++;
          const loading = isFirst ? ' loading="eager" fetchpriority="high"' : ' loading="lazy"';
          return `<img src="${escapeAttr(href)}" alt="${escapeAttr(alt)}"${title}${loading} width="1200" height="800" />`;
        };
      })(),
    },
  });

  return marked.parse(markdown);
};
