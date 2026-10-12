import MarkdownIt from 'markdown-it';

const md = new MarkdownIt({ html: false, linkify: true, breaks: true, typographer: false });
const defaultLink = md.renderer.rules.link_open ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  const token = tokens[idx];
  const href = String(token.attrGet('href') ?? '');
  if (/^https?:/i.test(href)) {
    token.attrSet('target', '_blank');
    token.attrSet('rel', 'noopener noreferrer nofollow');
  }
  return defaultLink(tokens, idx, options, env, self);
};

export function markdownHTML(source: string): string {
  return md.render(source ?? '');
}

export function markdown(source: string, className = 'md'): HTMLDivElement {
  const el = document.createElement('div');
  el.className = className;
  el.innerHTML = markdownHTML(source);
  return el;
}

export function plainText(source: string, limit = 240): string {
  const text = (source ?? '').replace(/[`*_>#~[\]()!-]/g, ' ').replace(/\s+/g, ' ').trim();
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}
