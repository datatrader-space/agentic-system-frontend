// A Help guide's HTML, made safe to show (ADM-1437, ADM-1444). The backend renders the guide's Markdown to HTML; only AADML
// staff write guides, but the page still keeps only the tags of a written document: no script, style, form, frame,
// image or event handler can come through. Links are checked one by one by the page (help/guides.js classifyLink).
//
// Its OWN DOMPurify instance: hooks are global to an instance, and markdown.js puts target="_blank" on every link of
// the shared one (a model's answer opens its links in a new tab). A guide's link to another guide opens here, so a
// guide never goes through the shared instance (found live, 2026-12-03: every guide link opened a new tab).
import DOMPurify from 'dompurify';

const TAGS = ['p', 'br', 'strong', 'em', 'b', 'i', 'code', 'pre', 'kbd', 'ul', 'ol', 'li', 'blockquote', 'h2', 'h3', 'h4',
  'h5', 'h6', 'hr', 'a', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'del', 'div', 'span', 'dl', 'dt', 'dd', 'sup'];

let purifier = null;
const guidePurifier = () => (purifier ||= DOMPurify(globalThis.window));

export function safeGuideHtml(html) {
  return guidePurifier().sanitize(String(html ?? ''), {
    ALLOWED_TAGS: TAGS,
    ALLOWED_ATTR: ['href', 'id', 'class', 'title', 'align', 'start'],
    // A link is kept only as a web address, a path of AADML or a place on this page; the page decides how it opens.
    ALLOWED_URI_REGEXP: /^(?:https?:\/\/|\/(?!\/)|#)/i,
  });
}
