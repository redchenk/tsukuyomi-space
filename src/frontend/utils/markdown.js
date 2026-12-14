import renderer from '../../../shared/markdown-core.cjs';
import media from '../../../shared/markdown-media.cjs';
import '../styles/markdown.css';

export const { renderMarkdown } = renderer;
export const { renderBilibiliEmbed, renderMediaCard, renderIframeEmbed } = media;

// v-html starts with escaped, selectable text. Only replace the requested
// leaf nodes with output from the same bounded engines used by the server.
// Late chunks must leave focus, media playback and open spoilers intact.
function enhance(root, { value, oldValue }) {
  if (!value || value === oldValue) return;
  const formulas = root.querySelectorAll('code[data-md-formula]');
  if (formulas.length) {
    import('../../../shared/markdown-math.cjs').then(({ default: { mathHtml } }) => {
      for (const node of formulas) {
        if (root.contains(node)) node.outerHTML = mathHtml(node.textContent, node.dataset.mdFormula === 'block');
      }
    }).catch(() => { /* Keep readable source on a failed chunk. */ });
  }
  const blocks = root.querySelectorAll('code[data-md-code]');
  if (blocks.length) {
    import('../../../shared/markdown-highlight.cjs').then(({ default: { highlightCode } }) => {
      for (const node of blocks) {
        if (!root.contains(node)) continue;
        const code = highlightCode(node.textContent, node.dataset.mdCode);
        if (code != null) node.innerHTML = code;
        node.removeAttribute('data-md-code');
      }
    }).catch(() => { /* The copy control works without highlighting. */ });
  }
}

export const vMarkdownExtras = { mounted: enhance, updated: enhance };

export function sanitizeRenderedHtml(html) {
  return String(html || '')
    .replace(/<\s*\/?\s*(script|style|object|embed|link|meta|base|form|input|button|textarea|select|option|svg|math)\b[^>]*>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s+srcdoc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s+style\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s+(href|src|poster|xlink:href)\s*=\s*(["'])\s*(?:javascript|vbscript):[\s\S]*?\2/gi, '')
    .replace(/\s+(href|src|poster|xlink:href)\s*=\s*(?:javascript|vbscript):[^\s>]+/gi, '');
}
