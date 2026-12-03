// A Help guide's HTML, made safe to show (ADM-1437). The backend renders the guide's Markdown to HTML; only AADML
// staff write guides, but the page still keeps only the tags of a written document: no script, style, form, frame,
// image or event handler can come through. Links are checked one by one by the page (api/help.js classifyLink).
import DOMPurify from 'dompurify';

const TAGS = ['p', 'br', 'strong', 'em', 'b', 'i', 'code', 'pre', 'kbd', 'ul', 'ol', 'li', 'blockquote', 'h2', 'h3', 'h4',
  'h5', 'h6', 'hr', 'a', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'del', 'div', 'span', 'dl', 'dt', 'dd', 'sup'];

export function safeGuideHtml(html) {
  return DOMPurify.sanitize(String(html ?? ''), {
    ALLOWED_TAGS: TAGS,
    ALLOWED_ATTR: ['href', 'id', 'class', 'title', 'align', 'start'],
    // A link is kept only as a web address, a path of AADML or a place on this page; the page decides how it opens.
    ALLOWED_URI_REGEXP: /^(?:https?:\/\/|\/(?!\/)|#)/i,
  });
}
