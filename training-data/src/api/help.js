// The Help page's guides (ADM-1437). They are AADML documentation pages, the same rows the public /docs page reads
// (ContentPage, page type "doc"), kept under the section parent "training-data" so they stay out of the public Docs
// sidebar. The backend seeds them (python manage.py seed_training_data_help); this page only reads them.
import { apiFetch } from './client.js';

export const HELP_SECTION = 'training-data';

// "#help" is the guides' home, "#help/<slug>" one guide, "#help/<slug>/<heading>" a heading in it.
export function readHelpHash(hash) {
  const found = /^#?help(?:\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?)?\/?$/i.exec(hash || '');
  if (!found) return null;
  return { slug: found[1] ? found[1].toLowerCase() : '', anchor: found[2] ? found[2].toLowerCase() : '' };
}

export const helpHref = (slug = '', anchor = '') => `#help${slug ? `/${slug}` : ''}${slug && anchor ? `/${anchor}` : ''}`;

// One guide row as the page shows it; anything the server leaves out is an empty value, never undefined.
export function toGuide(row) {
  return {
    slug: String(row?.slug || ''),
    title: String(row?.title || ''),
    excerpt: String(row?.excerpt || ''),
    category: String(row?.category || '').trim() || 'More guides',
    order: Number.isFinite(Number(row?.sort_order)) ? Number(row.sort_order) : 0,
    tags: Array.isArray(row?.tags) ? row.tags.map(t => String(t)) : [],
    minutes: Math.max(1, Number(row?.read_time_minutes) || 1),
    updated: row?.updated_at || row?.published_at || null,
  };
}

// Categories in the order of their first guide; the guides in each by their own order, then title.
export function groupGuides(guides) {
  const sorted = [...guides].sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
  const groups = [];
  const byName = new Map();
  for (const guide of sorted) {
    let group = byName.get(guide.category);
    if (!group) { group = { category: guide.category, guides: [] }; byName.set(guide.category, group); groups.push(group); }
    group.guides.push(guide);
  }
  return groups;
}

// The guides that match every word of the search, best first: a word in the title counts most, then a tag, then the
// summary or category. An empty search matches nothing (the page shows its categories instead).
export function searchGuides(guides, query) {
  const words = String(query || '').toLowerCase().split(/\s+/).map(w => w.replace(/[^a-z0-9.+-]/g, '')).filter(Boolean);
  if (!words.length) return [];
  const scored = [];
  for (const guide of guides) {
    const title = guide.title.toLowerCase();
    const tags = guide.tags.join(' ').toLowerCase();
    const rest = `${guide.excerpt} ${guide.category}`.toLowerCase();
    let score = 0;
    let all = true;
    for (const word of words) {
      const s = (title.includes(word) ? 6 : 0) + (tags.includes(word) ? 3 : 0) + (rest.includes(word) ? 1 : 0);
      if (!s) { all = false; break; }
      score += s;
    }
    if (all) scored.push({ guide, score });
  }
  return scored.sort((a, b) => b.score - a.score || a.guide.order - b.guide.order).map(s => s.guide);
}

// The guide before and after this one in reading order (across categories), for the pager under a guide.
export function neighbours(groups, slug) {
  const flat = groups.flatMap(g => g.guides);
  const at = flat.findIndex(g => g.slug === slug);
  if (at < 0) return { previous: null, next: null };
  return { previous: flat[at - 1] || null, next: flat[at + 1] || null };
}

// A link inside a guide: another guide opens here, a page of this app or of AADML opens in this tab, any other web
// address opens in a new tab. Anything else (javascript:, data:, mailto: …) is not a link.
export function classifyLink(href) {
  const value = String(href || '').trim();
  const guide = /^(?:\/dashboard\/training-data\/)?#help(?:\/|$)/i.exec(value);
  if (guide) return { kind: 'guide', hash: value.slice(value.indexOf('#')) };
  if (/^\/dashboard\/training-data\/#[a-z0-9/_-]*$/i.test(value) || /^#[a-z0-9/_-]*$/i.test(value)) return { kind: 'app', hash: value.slice(value.indexOf('#')) };
  if (/^\/(?!\/)[^\s]*$/.test(value)) return { kind: 'aadml', href: value };
  if (/^https?:\/\//i.test(value)) return { kind: 'external', href: value };
  return { kind: 'none' };
}

export async function listGuides(fetchImpl) {
  const body = await apiFetch(`/content/pages/?type=doc&parent=${HELP_SECTION}`, fetchImpl ? { fetchImpl } : undefined);
  return (Array.isArray(body?.pages) ? body.pages : []).map(toGuide).filter(g => g.slug && g.title);
}

export async function getGuide(slug, fetchImpl) {
  const body = await apiFetch(`/content/pages/${encodeURIComponent(slug)}/`, fetchImpl ? { fetchImpl } : undefined);
  const page = body?.page || {};
  // Only a guide of this section opens here: any other CMS page is not one of these guides.
  if (page.parent_slug !== HELP_SECTION) return null;
  return { ...toGuide(page), html: String(page.content_html || '') };
}
