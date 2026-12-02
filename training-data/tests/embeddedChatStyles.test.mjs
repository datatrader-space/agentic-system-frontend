// ADM-1419: AADML's chat embedded in Training Data is drawn as in AADML (its Tailwind classes and its components' own
// @apply rules are built here), and the two looks never reach into each other: the chat's classes and base stay inside
// its box (.ec) and off the page's own slot content (.ec-page); the page's section rules stop at the chat's edge.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { moduleFiles } from '../../scripts/module-files.js';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const src = fileURLToPath(new URL('../../src', import.meta.url));

test('the chat\'s Tailwind is built from its own files, under its box, without Tailwind\'s reset', () => {
  const config = read('../vite.config.mjs');
  assert.match(config, /moduleFiles\(`\$\{aadmlSrc\}\/components\/chat\/EmbeddedChat\.vue`, aadmlSrc\)/);
  assert.match(config, /important: ':where\(\.ec\)'/);
  assert.match(config, /corePlugins: \{ preflight: false \}/);
  assert.match(config, /postcss: \{ plugins: \[tailwindcss\(chatTailwind\), autoprefixer\(\)\] \}/);
  const css = read('../../src/styles/embedded-chat.css');
  assert.match(css, /@tailwind base;/);
  assert.match(css, /@tailwind utilities;\s*$/);
  assert.doesNotMatch(css, /@tailwind components/);
});

test('the chat\'s files are found by following its imports', () => {
  const files = moduleFiles(`${src}/components/chat/EmbeddedChat.vue`, src).map((f) => f.slice(src.length + 1));
  for (const f of ['components/chat/EmbeddedChat.vue', 'components/chat/ChatComposer.vue', 'components/chat/WorkTimeline.vue',
    'components/HITLModal.vue', 'components/AgentActivityTimeline.vue', 'stores/useChatStore.js']) {
    assert.ok(files.includes(f), `${f} is one of the chat's files`);
  }
  assert.ok(files.every((f) => !f.includes('node_modules')), 'packages are left out');
  assert.ok(!files.some((f) => f.startsWith('views/')), 'no page of AADML is pulled in');
});

test('the chat\'s base reaches its own parts only, never a page\'s slot content', () => {
  const css = read('../../src/styles/embedded-chat.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [...css.matchAll(/([^{}@;]+)\{[^}]*\}/g)].map((m) => m[1].trim()).filter((s) => !s.startsWith('.sr-only'));
  assert.ok(selectors.length > 10);
  for (const sel of selectors) {
    for (const part of sel.split(/,(?![^(]*\))/)) {
      assert.match(part.trim(), /\.ec\b/, `${part.trim()} stays inside the chat`);
    }
  }
  const chat = read('../../src/components/chat/EmbeddedChat.vue');
  for (const slot of ['before', 'intro', 'after', 'below']) {
    assert.match(chat, new RegExp(`class="[^"]*\\bec-page\\b[^"]*"><slot name="${slot}" />`), `the ${slot} slot is the page's own`);
  }
});

test('the page\'s .studio element rules stop at the chat\'s edge, with their weight unchanged', () => {
  const studio = read('../src/studio.css');
  for (const el of ['p', 'h2', 'h3', 'select', 'table', 'th', 'td', 'pre']) {
    assert.doesNotMatch(studio, new RegExp(`\\.studio ${el}[{,]`), `.studio ${el} reaches into the chat`);
    assert.match(studio, new RegExp(`\\.studio ${el}:where\\(:not\\(\\.ec \\*\\)\\)`));
  }
});
