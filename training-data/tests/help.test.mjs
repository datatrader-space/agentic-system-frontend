import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';

// DOMPurify needs a DOM: it is given one before guideHtml.js is loaded, as the browser gives it.
globalThis.window = new JSDOM('').window;
// markdown.js is loaded first, as on the page: its hook puts target="_blank" on every link of the shared DOMPurify.
const { safeMarkdown } = await import('../src/markdown.js');
const { safeGuideHtml } = await import('../src/guideHtml.js');
const { readHelpHash, helpHref, toGuide, groupGuides, searchGuides, neighbours, classifyLink, listGuides, getGuide, HELP_SECTION } = await import('../src/api/help.js');

const reply = body => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
const row = (slug, category, sort_order, extra = {}) => ({ slug, title: slug.replace(/-/g, ' '), category, sort_order, excerpt: '', tags: [], ...extra });

test('the Help addresses: home, a guide, a heading in a guide; anything else is not Help', () => {
  assert.deepEqual(readHelpHash('#help'), { slug: '', anchor: '' });
  assert.deepEqual(readHelpHash('#help/'), { slug: '', anchor: '' });
  assert.deepEqual(readHelpHash('#help/connect-your-machine'), { slug: 'connect-your-machine', anchor: '' });
  assert.deepEqual(readHelpHash('#help/connect-your-machine/install'), { slug: 'connect-your-machine', anchor: 'install' });
  assert.equal(readHelpHash('#helpers'), null);
  assert.equal(readHelpHash('#projects'), null);
  assert.equal(readHelpHash('#project/abc/upload'), null);
  assert.equal(readHelpHash('#help/<script>'), null);
  assert.equal(helpHref(), '#help');
  assert.equal(helpHref('a'), '#help/a');
  assert.equal(helpHref('a', 'b'), '#help/a/b');
  assert.equal(helpHref('', 'b'), '#help');
});

test('categories keep the order of their first guide, and guides their own order', () => {
  const groups = groupGuides([row('train', 'Train models', 30), row('intro', 'Get started', 1), row('first', 'Get started', 2), row('gpu', 'Train models', 31), { slug: 'x', title: 'X', sort_order: 99 }].map(toGuide));
  assert.deepEqual(groups.map(g => g.category), ['Get started', 'Train models', 'More guides']);
  assert.deepEqual(groups[0].guides.map(g => g.slug), ['intro', 'first']);
  assert.deepEqual(groups[1].guides.map(g => g.slug), ['train', 'gpu']);
});

test('a server row with missing fields becomes a guide with empty values, never undefined', () => {
  const guide = toGuide({ slug: 'a', title: 'A', tags: 'oops', read_time_minutes: 0 });
  assert.equal(guide.category, 'More guides');
  assert.deepEqual(guide.tags, []);
  assert.equal(guide.minutes, 1);
  assert.equal(guide.excerpt, '');
});

test('search needs every word, ranks a title above a tag above the summary, and an empty search finds nothing', () => {
  const guides = [
    toGuide(row('connect-a-camera', 'Cameras and streams', 50, { title: 'Connect a camera', tags: ['rtsp'] })),
    toGuide(row('start-a-stream', 'Cameras and streams', 51, { title: 'Start a live stream', excerpt: 'Run a model on a camera.' })),
    toGuide(row('train', 'Train models', 30, { title: 'Train a model', tags: ['camera'] })),
  ];
  assert.deepEqual(searchGuides(guides, ''), []);
  assert.deepEqual(searchGuides(guides, 'camera').map(g => g.slug), ['connect-a-camera', 'train', 'start-a-stream']);
  assert.deepEqual(searchGuides(guides, 'RTSP camera').map(g => g.slug), ['connect-a-camera']);
  assert.deepEqual(searchGuides(guides, 'zebra'), []);
});

test('the pager walks the guides in reading order across categories', () => {
  const groups = groupGuides([row('a', 'One', 1), row('b', 'One', 2), row('c', 'Two', 3)].map(toGuide));
  assert.equal(neighbours(groups, 'a').previous, null);
  assert.equal(neighbours(groups, 'b').next.slug, 'c');
  assert.equal(neighbours(groups, 'c').next, null);
  assert.deepEqual(neighbours(groups, 'zzz'), { previous: null, next: null });
});

test('a link in a guide: another guide and an app page open here, a web address in a new tab, a script never', () => {
  assert.deepEqual(classifyLink('/dashboard/training-data/#help/start-a-stream'), { kind: 'guide', hash: '#help/start-a-stream' });
  assert.deepEqual(classifyLink('#help/start-a-stream/zones'), { kind: 'guide', hash: '#help/start-a-stream/zones' });
  assert.deepEqual(classifyLink('/dashboard/training-data/#machines'), { kind: 'app', hash: '#machines' });
  assert.deepEqual(classifyLink('/dashboard/billing'), { kind: 'aadml', href: '/dashboard/billing' });
  assert.deepEqual(classifyLink('https://www.python.org/downloads/'), { kind: 'external', href: 'https://www.python.org/downloads/' });
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', '//evil.example/x', 'mailto:a@b.c', '']) assert.equal(classifyLink(bad).kind, 'none', bad);
});

test('a guide keeps its document tags and loses anything that could run', () => {
  const html = safeGuideHtml('<h2 id="install">Install</h2><p><strong>Run</strong> <code>pip</code> <kbd>Ctrl</kbd></p><table><tr><td>a</td></tr></table>'
    + '<script>alert(1)</script><img src=x onerror=alert(2)><iframe src="https://x"></iframe><a href="javascript:alert(3)">x</a><style>p{}</style><form></form>');
  assert.match(html, /<h2 id="install">Install<\/h2>/);
  assert.match(html, /<kbd>Ctrl<\/kbd>/);
  assert.match(html, /<table>/);
  assert.doesNotMatch(html, /<script|<img|onerror|<iframe|javascript:|<style|<form/i);
  assert.match(safeGuideHtml('<a href="#help/x">x</a><a href="/dashboard/">y</a><a href="https://a.b/">z</a>'), /href="#help\/x".*href="\/dashboard\/".*href="https:\/\/a\.b\/"/);
});

test('a guide link is never given a new tab by another page\'s sanitiser hook', () => {
  // Found live on aadml.com, 2026-12-03: every link of a guide opened a new tab.
  assert.match(safeMarkdown('[a](https://a.b/)'), /target="_blank"/);          // the shared hook is really there
  const html = safeGuideHtml('<a href="#help/td-costs">costs</a> <a href="#machines">machines</a> <a href="https://a.b/">web</a>');
  assert.doesNotMatch(html, /target=/);
  const view = readFileSync(new URL('../src/components/TrainingHelp.vue', import.meta.url), 'utf8');
  assert.match(view, /link\.kind === 'aadml'\) \{ a\.removeAttribute\('target'\); a\.removeAttribute\('rel'\); \}/);
});

test('the guides are read from the documentation pages of the Training Data section', async () => {
  const guides = await listGuides(async url => {
    assert.equal(url, `/api/content/pages/?type=doc&parent=${HELP_SECTION}`);
    return reply({ pages: [row('intro', 'Get started', 1), { slug: '', title: 'no slug' }, { slug: 'x' }] });
  });
  assert.deepEqual(guides.map(g => g.slug), ['intro']);
});

test('only a page of this section opens as a guide', async () => {
  const guide = await getGuide('intro', async url => {
    assert.equal(url, '/api/content/pages/intro/');
    return reply({ page: { ...row('intro', 'Get started', 1), parent_slug: HELP_SECTION, content_html: '<p>Hi</p>' } });
  });
  assert.equal(guide.html, '<p>Hi</p>');
  assert.equal(await getGuide('privacy-policy', async () => reply({ page: { slug: 'privacy-policy', parent_slug: '', content_html: '' } })), null);
});
