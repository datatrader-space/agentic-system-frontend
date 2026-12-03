import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';

// The in-app Help is shared by Training Data (#help/…) and Video Studio (#guide/… on /dashboard/video-studio/help):
// src/help/guides.js, src/help/guideHtml.js and src/components/help/GuideHelp.vue (ADM-1437, ADM-1444).
// DOMPurify needs a DOM: it is given one before guideHtml.js is loaded, as the browser gives it.
globalThis.window = new JSDOM('').window;
// markdown.js is loaded first, as on the page: its hook puts target="_blank" on every link of the shared DOMPurify.
const { safeMarkdown } = await import('../src/markdown.js');
const { safeGuideHtml } = await import('../../src/help/guideHtml.js');
const { readHelpHash, helpHref, toGuide, groupGuides, searchGuides, neighbours, classifyLink, listGuides, getGuide } = await import('../../src/help/guides.js');

const row = (slug, category, sort_order, extra = {}) => ({ slug, title: slug.replace(/-/g, ' '), category, sort_order, excerpt: '', tags: [], ...extra });
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('the Help addresses: home, a guide, a heading in a guide, for each product prefix; anything else is not Help', () => {
  assert.deepEqual(readHelpHash('#help'), { slug: '', anchor: '' });
  assert.deepEqual(readHelpHash('#help/'), { slug: '', anchor: '' });
  assert.deepEqual(readHelpHash('#help/connect-your-machine'), { slug: 'connect-your-machine', anchor: '' });
  assert.deepEqual(readHelpHash('#help/connect-your-machine/install'), { slug: 'connect-your-machine', anchor: 'install' });
  for (const bad of ['#helpers', '#projects', '#project/abc/upload', '#help/<script>']) assert.equal(readHelpHash(bad), null, bad);
  assert.deepEqual(readHelpHash('#guide/vs-first-video', 'guide'), { slug: 'vs-first-video', anchor: '' });
  assert.equal(readHelpHash('#help/vs-first-video', 'guide'), null);
  assert.equal(helpHref(), '#help');
  assert.equal(helpHref('a'), '#help/a');
  assert.equal(helpHref('a', 'b'), '#help/a/b');
  assert.equal(helpHref('', 'b'), '#help');
  assert.equal(helpHref('a', 'b', 'guide'), '#guide/a/b');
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

test('a link in a guide: another guide and an app page open here, an AADML page in this tab, a web address in a new tab, a script never', () => {
  const td = { prefix: 'help', appPath: '/dashboard/training-data/' };
  assert.deepEqual(classifyLink('/dashboard/training-data/#help/start-a-stream', td), { kind: 'guide', hash: '#help/start-a-stream' });
  assert.deepEqual(classifyLink('#help/start-a-stream/zones', td), { kind: 'guide', hash: '#help/start-a-stream/zones' });
  assert.deepEqual(classifyLink('/dashboard/training-data/#machines', td), { kind: 'app', hash: '#machines' });
  assert.deepEqual(classifyLink('/dashboard/billing', td), { kind: 'aadml', href: '/dashboard/billing' });
  assert.deepEqual(classifyLink('https://www.python.org/downloads/', td), { kind: 'external', href: 'https://www.python.org/downloads/' });
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', '//evil.example/x', 'mailto:a@b.c', '']) assert.equal(classifyLink(bad, td).kind, 'none', bad);
  const vs = { prefix: 'guide', appPath: '/dashboard/video-studio/help' };
  assert.deepEqual(classifyLink('/dashboard/video-studio/help#guide/vs-costs', vs), { kind: 'guide', hash: '#guide/vs-costs' });
  assert.deepEqual(classifyLink('/dashboard/video-studio/library', vs), { kind: 'aadml', href: '/dashboard/video-studio/library' });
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
  assert.match(read('../../src/components/help/GuideHelp.vue'), /link\.kind === 'aadml'\) \{ a\.removeAttribute\('target'\); a\.removeAttribute\('rel'\); \}/);
});

test('the guides are read from the documentation pages of the product\'s section, and only its pages open', async () => {
  const getJson = async path => {
    if (path === '/content/pages/?type=doc&parent=training-data') return { pages: [row('intro', 'Get started', 1), { slug: '', title: 'no slug' }, { slug: 'x' }] };
    if (path === '/content/pages/intro/') return { page: { ...row('intro', 'Get started', 1), parent_slug: 'training-data', content_html: '<p>Hi</p>' } };
    if (path === '/content/pages/privacy-policy/') return { page: { slug: 'privacy-policy', parent_slug: '', content_html: '' } };
    throw new Error(`unexpected ${path}`);
  };
  assert.deepEqual((await listGuides('training-data', getJson)).map(g => g.slug), ['intro']);
  assert.equal((await getGuide('training-data', 'intro', getJson)).html, '<p>Hi</p>');
  assert.equal(await getGuide('training-data', 'privacy-policy', getJson), null);
  assert.equal(await getGuide('video-studio', 'intro', getJson), null);      // a Training Data guide never opens in the Studio
});

test('each product hosts the one shared Help page with its own section, prefix and path', () => {
  const td = read('../src/components/TrainingHelp.vue');
  assert.match(td, /import GuideHelp from '@\/components\/help\/GuideHelp\.vue'/);
  assert.match(td, /section="training-data" prefix="help" app-path="\/dashboard\/training-data\/"/);
  assert.match(read('../src/App.vue'), /import \{ readHelpHash \} from '@\/help\/guides\.js'/);
});
