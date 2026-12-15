import test from 'node:test';
import assert from 'node:assert/strict';
import { U } from './uuid.mjs';
import { readFileSync } from 'node:fs';
import {
  openModelsApi, cleanQuery, queryProblem, hubLink, shortCount, bytesText, usesText, stateBadge, anyFetching,
  hiddenSummary, mergePage, resultsSaid, addRefusal, addedFor, SEARCH_KINDS, SHOWN, QUERY_LIMIT, quoteLines, quoteNote, modelBadge,
  storageLine, placeChoices, quoteFor, placeLine,
} from '../src/api/openModels.js';

function fakeStore() {
  const data = { activeWorkspaceId: U(7), activeWorkspace: JSON.stringify({ id: U(7), name: 'Acme' }) };
  return { getItem: key => data[key] ?? null };
}

async function capture(call) {
  const seen = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => { seen.push({ url, init }); return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } }); };
  try { await call(); } finally { globalThis.fetch = original; }
  return seen;
}

test('the API helpers call the backend paths, with the query and the body the backend reads', async () => {
  const seen = await capture(async () => {
    await openModelsApi.search({ q: '  small   qwen ', kind: 'chat', cursor: 'abc=' });
    await openModelsApi.search();
    await openModelsApi.list();
    await openModelsApi.add('Qwen/Qwen2.5-0.5B-Instruct', 'machines');
    await openModelsApi.remove(U(12));
    await openModelsApi.copy(U(12), 'platform');
    await openModelsApi.quote('acme/yolo');
    await openModelsApi.quote('acme/yolo', 'weights/best.pt');
    await openModelsApi.add('acme/yolo', 'machines', 'weights/best.pt');
  });
  assert.equal(seen[0].url, '/api/training-data/app/open-models/?q=small+qwen&kind=chat&cursor=abc%3D');
  assert.equal(seen[1].url, '/api/training-data/app/open-models/?kind=all');
  assert.equal(seen[2].url, '/api/training-data/app/workspace/open-models/');
  assert.equal(seen[3].url, '/api/training-data/app/workspace/open-models/');
  assert.equal(seen[3].init.method, 'POST');
  assert.deepEqual(JSON.parse(seen[3].init.body), { repo: 'Qwen/Qwen2.5-0.5B-Instruct', place: 'machines' });
  assert.equal(seen[5].url, `/api/training-data/app/workspace/open-models/${U(12)}/copy/`);
  assert.deepEqual(JSON.parse(seen[5].init.body), { place: 'platform' });
  assert.equal(seen[4].url, `/api/training-data/app/workspace/open-models/${U(12)}/remove/`);
  assert.equal(seen[4].init.method, 'POST');
  // ADM-1566: a sealed repository with several model files: the chosen file goes with the quote and the add.
  assert.equal(seen[6].url, '/api/training-data/app/open-models/quote/?repo=acme%2Fyolo');
  assert.equal(seen[7].url, '/api/training-data/app/open-models/quote/?repo=acme%2Fyolo&file=weights%2Fbest.pt');
  assert.deepEqual(JSON.parse(seen[8].init.body), { repo: 'acme/yolo', place: 'machines', file: 'weights/best.pt' });
  for (const call of seen) {
    assert.equal(call.init.credentials, 'same-origin');
    assert.equal(call.init.redirect, 'error');
    assert.equal(call.init.headers.Authorization, undefined);
  }
});

test('the words are one line, and at most the limit', () => {
  assert.equal(cleanQuery('  a \n b\t c '), 'a b c');
  assert.equal(cleanQuery(undefined), '');
  assert.equal(queryProblem('x'.repeat(QUERY_LIMIT)), '');
  assert.equal(queryProblem('x'.repeat(QUERY_LIMIT + 1)), `Search with at most ${QUERY_LIMIT} characters.`);
  // The admin's kinds on the person's side (owner, 2026-11-26), 10 results at a time.
  assert.deepEqual(SEARCH_KINDS.map(k => k.value),
    ['all', 'chat', 'photo', 'image_generation', 'video_generation', 'video_understanding']);
  assert.equal(SHOWN, 10);
});

test('a link to Hugging Face is built only from a checked repository name', () => {
  assert.equal(hubLink('Qwen/Qwen2.5-0.5B-Instruct'), 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct');
  for (const bad of ['javascript:alert(1)', 'https://evil.example.com/x', '../etc/passwd', 'a/../b', 'owner', 'a/b/c',
    'a/b c', '<script>/x', '', null, undefined]) {
    assert.equal(hubLink(bad), '', String(bad));
  }
});

test('counts, sizes and uses read in plain words', () => {
  assert.equal(shortCount(999), '999');
  assert.equal(shortCount(1234), '1.2K');
  assert.equal(shortCount(1000), '1K');
  assert.equal(shortCount(3_400_000), '3.4M');
  assert.equal(shortCount('x'), '0');
  assert.equal(bytesText(988_097_824), '942 MB');
  assert.equal(bytesText(3 * 1024 ** 3), '3 GB');
  assert.equal(bytesText(7000), '7 KB');
  assert.equal(usesText(['train', 'deploy']), 'Train, or deploy as is');
  assert.equal(usesText(['train']), 'Train');
  assert.equal(usesText(['deploy']), 'Deploy as is');
  assert.equal(usesText([]), '');
});

test('an added model says where it stands', () => {
  assert.deepEqual(stateBadge('ready'), ['green', 'Ready']);
  assert.deepEqual(stateBadge('fetching'), ['purple', 'Being fetched']);
  assert.deepEqual(stateBadge('failed'), ['amber', 'Fetch failed']);
  assert.deepEqual(stateBadge('other'), ['neutral', 'Not added']);
  assert.equal(anyFetching([{ state: 'ready' }, { state: 'fetching' }]), true);
  assert.equal(anyFetching([{ state: 'ready' }]), false);
  assert.equal(anyFetching(null), false);
});

test('the models left out of a page are said with their reasons, none hidden', () => {
  const reasons = { licence: 'Its licence does not allow commercial use, or it names no licence.', size: 'It is too large.' };
  assert.equal(hiddenSummary({}, reasons), '');
  assert.equal(hiddenSummary({ licence: 0 }, reasons), '');
  assert.equal(hiddenSummary({ size: 1 }, reasons), '1 model on this page is not shown (1: it is too large).');
  assert.equal(hiddenSummary({ size: 1, licence: 3, weights: 2 }, reasons),
    '6 models on this page are not shown (3: its licence does not allow commercial use, or it names no licence; 2: weights; 1: it is too large).');
});

test('the next page adds to the shown results, each model once, and nothing is cut', () => {
  const first = Array.from({ length: 50 }, (_, i) => ({ repo: `a/m${i}` }));
  const second = [{ repo: 'a/m49' }, ...Array.from({ length: 50 }, (_, i) => ({ repo: `b/m${i}` }))];
  const merged = mergePage(first, second);
  assert.equal(merged.length, 100);
  assert.equal(merged[50].repo, 'b/m0');
  assert.equal(resultsSaid(0, false), 'No model matches. Try other words, or switch between Photo and Chat.');
  assert.equal(resultsSaid(1, false), '1 model shown.');
  assert.equal(resultsSaid(100, true), '100 models shown; more can be loaded.');
});

test('the Add dialog asks which model file when a sealed repository holds several, and Add waits for it (ADM-1566)', () => {
  const component = readFileSync(new URL('../src/components/OpenModels.vue', import.meta.url), 'utf8');
  assert.match(component, /data-test="om-file"/);
  assert.match(component, /openModelsApi\.quote\(row\.repo, file\.value\)/);
  assert.match(component, /openModelsApi\.add\(row\.repo, place\.value, file\.value\)/);
  assert.match(component, /:disabled="!quote \|\| quoting \|\| !!adding \|\| !place \|\| mustChoose"/);
});

test('the page shows the Hub\'s words as text only and is mounted on the Models page', () => {
  const component = readFileSync(new URL('../src/components/OpenModels.vue', import.meta.url), 'utf8');
  assert.equal(/v-html/.test(component), false, 'no Hub text is ever rendered as HTML');
  assert.equal(/window\.(confirm|alert|prompt)\(|\b(confirm|alert|prompt)\(/.test(component.replace(/<style[\s\S]*<\/style>/, '')), false, 'no native dialog');
  assert.match(component, /aria-live="polite"/);
  assert.match(component, /rel="noopener noreferrer"/);
  assert.match(component, /:href="hubLink\(/);
  assert.equal(/:href="row\.link"/.test(component), false, 'a link is never taken from the Hub\'s answer');
  assert.match(component, /@media \(max-width:640px\)/);
  assert.match(component, /prefers-reduced-motion/);
  assert.equal(/\bnotice\b/i.test(component.replace(/<style[\s\S]*<\/style>/, '')), false, 'say notification, never notice');
  const page = readFileSync(new URL('../src/components/WorkspaceModels.vue', import.meta.url), 'utf8');
  assert.match(page, /import OpenModels from '\.\/OpenModels\.vue';/);
  assert.match(page, /\{[^}]*name: 'Open models', icon: Globe[^}]*\}/);
  assert.match(page, /<OpenModels\b[^>]*v-else-if="active==='Open models'"[^>]*:usable="openRows" :initial-words="askedRepo" @use="openUse" @try="startTrying" @changed="load"\/>/);
});

test('a workspace\'s open models are listed once, on the Open models tab, with Use model and Try it there', () => {
  const page = readFileSync(new URL('../src/components/WorkspaceModels.vue', import.meta.url), 'utf8');
  const mine = page.slice(page.indexOf(`v-if="active==='My models'"`), page.indexOf(`v-else-if="active==='Ready-to-use models'"`));
  assert.equal(/openRows|Open models of this workspace|id="try-open"/.test(mine), false, 'My models shows trained models only');
  // Try it opens the one Try side panel (owner, 2026-11-30): no inline section and no slot under the list.
  assert.doesNotMatch(page, /id="try-open"|<template #trying>|function tryOpen/);
  assert.match(page, /<section v-if="trying" id="try-published" class="panel try-panel try-side"/);
  const component = readFileSync(new URL('../src/components/OpenModels.vue', import.meta.url), 'utf8');
  assert.doesNotMatch(component, /<slot name="trying"/);
  assert.match(component, /v-if="usableOf\(m\)\?\.use && usableOf\(m\)\.may\.use"[^>]*@click="emit\('use', usableOf\(m\)\)"/);
  assert.match(component, /v-if="usableOf\(m\)\?\.may\.use" :disabled="!usableOf\(m\)\.may\.try"[^>]*@click="emit\('try', usableOf\(m\)\)"/);
  assert.match(component, /new Map\(props\.usable\.map\(row => \[row\.id, row\]\)\)/, 'a row is matched by the added model\'s id only');
});

test('the workspace header goes with every call, so the backend answers for the workspace chosen in AADML', async () => {
  const seen = [];
  const { apiFetch } = await import('../src/api/client.js');
  await apiFetch('/training-data/app/workspace/open-models/', {
    store: fakeStore(),
    fetchImpl: async (url, init) => { seen.push(init); return new Response('{"models":[]}', { status: 200, headers: { 'content-type': 'application/json' } }); },
  });
  assert.equal(seen[0].headers['X-Workspace-ID'], U(7));
});

test('a model AADML only serves can be added; a gated one only once AADML\'s access is set up', () => {
  const deployOnly = { repo: 'acme/detr', uses: ['deploy'], gated: false };
  const gated = { repo: 'meta-llama/x', uses: ['train', 'deploy'], gated: true, gated_note: 'AADML adds such a model only once its own Hugging Face access is set up.' };
  assert.equal(addRefusal(deployOnly, { mayAdd: true }), '');
  assert.equal(addRefusal(deployOnly, { mayAdd: false }), 'Adding a model needs the Train right in this workspace.');
  assert.equal(addRefusal(gated, { mayAdd: true, gatedEnabled: false }), gated.gated_note);
  assert.equal(addRefusal(gated, { mayAdd: true, gatedEnabled: true }), '');
  assert.equal(addRefusal({ ...gated, gated_note: '' }, { mayAdd: true }).includes('not set up yet'), true);
  assert.equal(addRefusal({ uses: [] }, { mayAdd: true }), 'AADML can neither train nor serve this model.');
  assert.equal(addedFor({ uses: ['deploy'] }), 'Deployed as is from a dedicated deployment; not offered for training.');
  assert.equal(addedFor({ uses: ['train'] }), 'Offered in the Train tab.');
  assert.equal(addedFor({ uses: ['train', 'deploy'] }), 'Offered in the Train tab, and can be deployed as is.');
  assert.equal(addedFor({}), '');
  // A sealed model is not deployed from a dedicated deployment: it runs on the person's own machines (ADM-1533 live).
  assert.equal(addedFor({ uses: ['deploy'], sealed: { loader: 'sklearn' } }), 'Used as is; not offered for training.');
  for (const text of [addRefusal(deployOnly, { mayAdd: true }), addedFor({ uses: ['deploy'] })]) {
    assert.equal(/cannot be trained/.test(text), false);
  }
});

test('the Add dialog asks the backend what adding costs, and shows its prices as they are', async () => {
  const seen = await capture(async () => { await openModelsApi.quote('Qwen/Qwen2.5-0.5B-Instruct'); });
  assert.equal(seen[0].url, '/api/training-data/app/open-models/quote/?repo=Qwen%2FQwen2.5-0.5B-Instruct');
  assert.equal(seen[0].init.method ?? 'GET', 'GET');
  // The prices are the backend's text, with the markup in: shown as given, never worked out on the page.
  const quote = {
    repo: 'Qwen/Qwen2.5-0.5B-Instruct', name: 'Qwen2.5-0.5B-Instruct', publisher: 'Qwen', licence: 'apache-2.0',
    licence_name: 'Apache 2.0', size: '494M', bytes: 988_125_824,
    price: { paid: true, fetch: { about: '$0.0053', at_most: '$0.07' }, storage: { per_day: '$0.0009' },
             note: 'The fetch is charged for the time it really takes on ml.m5.large.' },
  };
  assert.deepEqual(quoteLines(quote), [
    { label: 'Model', value: 'Qwen / Qwen2.5-0.5B-Instruct' },
    { label: 'Licence', value: 'Apache 2.0' },
    { label: 'Size', value: '494M, 942 MB' },
    { label: 'Fetch', value: 'About $0.0053, up to $0.07 held' },
    { label: 'Storage', value: '$0.0009 a day, charged a day in advance' },
  ]);
  assert.equal(quoteNote(quote), 'The fetch is charged for the time it really takes on ml.m5.large.');
  const other = { ...quote, price: { ...quote.price, fetch: { about: '$9.99', at_most: '$12.00' }, storage: { per_day: '$1.23' } } };
  assert.equal(quoteLines(other)[3].value, 'About $9.99, up to $12.00 held', 'the page shows what it is given, whatever it is');
  assert.equal(quoteLines(other)[4].value, '$1.23 a day, charged a day in advance');
  assert.deepEqual(quoteLines({ ...quote, price: { paid: false, note: 'Not charged.' } }).at(-1), { label: 'Cost', value: 'Not charged on this server' });
  assert.deepEqual(quoteLines(null), []);
  assert.equal(quoteNote({}), '');
});

test('an added model says its storage a day and whether it is paid', () => {
  assert.deepEqual(modelBadge({ state: 'ready', unpaid: true }), ['amber', 'Unpaid']);
  assert.deepEqual(modelBadge({ state: 'ready', unpaid: false }), ['green', 'Ready']);
  assert.deepEqual(modelBadge({ state: 'fetching', unpaid: true }), ['purple', 'Being fetched']);
  assert.equal(storageLine({ storage: { charged: true, paid: true, said: 'Storage $0.0009 a day, paid a day in advance.' } }),
    'Storage $0.0009 a day, paid a day in advance.');
  assert.equal(storageLine({ storage: { charged: false } }), '');
  assert.equal(storageLine({}), '');
});

test('Add opens the app\'s own dialog with the backend\'s numbers, and the workspace list shows the storage', () => {
  const component = readFileSync(new URL('../src/components/OpenModels.vue', import.meta.url), 'utf8');
  assert.match(component, /@click="askAdd\(row\)"/, 'Add on a card opens the dialog, it does not add');
  assert.match(component, /openModelsApi\.quote\(row\.repo, file\.value\)/);
  assert.match(component, /<UiDialog :open="!!confirming"/);
  assert.match(component, /v-for="line in quoteLines\(shownQuote\)"/);        // the chosen place's price (phase 2b)
  assert.match(component, />Cancel</);
  assert.equal(/\$\{?\s*\(?\s*Number\(|toFixed\(/.test(component.replace(/<style[\s\S]*<\/style>/, '')), false, 'no price is worked out on the page');
  assert.match(component, /storageLine\(m\)/);
  assert.match(component, /modelBadge\(m\)/);
  const page = readFileSync(new URL('../src/components/WorkspaceModels.vue', import.meta.url), 'utf8');
  assert.match(page, /is charged by the second it takes<template v-if="state\?\.price">, \{\{ state\.price \}\}<\/template>\./);
  assert.equal(/by the second it takes<template v-if="state\?\.price"> \(/.test(page), false);
});

// Live, 2026-11-12: a model whose fetch failed (RunPod had no machine free) could only be removed and added again.
test('an added model whose fetch failed offers Fetch again, through the same priced dialog as Add', () => {
  const page = readFileSync(new URL('../src/components/OpenModels.vue', import.meta.url), 'utf8');
  assert.match(page, /v-if="mayAdd && m\.state==='failed'"[^>]*@click="askAdd\(m\)"/);
  assert.match(page, /'Fetch again'/);
});

// ADM-1365 phase 2b: the person chooses where a model is downloaded; nothing is picked for them.
test("the places are the backend's, each with its price or why not, and the chosen price is what the dialog shows", () => {
  const paid = (about, day) => ({ paid: true, fetch: { about, at_most: '$1.00' }, storage: { per_day: day }, note: `note ${about}` });
  const quote = { repo: 'a/b', places: [
    { value: 'machines', label: 'Your own machines', price: paid('$0.01', '$0.0001') },
    { value: 'platform', label: "AADML's platform machine", refused: 'The platform machine is offline.' },
    { value: 'runpod', label: 'RunPod', price: paid('$0.20', '$0.03') }], price: paid('$0.20', '$0.03') };
  const shown = placeChoices(quote);
  assert.deepEqual(shown.map(c => c.value), ['machines', 'platform', 'runpod']);
  assert.equal(shown[0].price, 'About $0.01, then $0.0001 a day');
  assert.equal(shown[1].refused, 'The platform machine is offline.');
  assert.match(shown[0].help, /cannot run on RunPod until you make a copy/);
  assert.deepEqual(placeChoices(quote, { only: ['platform', 'runpod'] }).map(c => c.value), ['platform', 'runpod']);
  assert.equal(quoteFor(quote, 'machines').price.fetch.about, '$0.01');
  assert.equal(quoteFor(quote, '').price.fetch.about, '$0.20');
  assert.match(placeLine({ state: 'ready', complete: false }), /Make a copy to use it on RunPod/);
  assert.equal(placeLine({ state: 'ready', complete: true }), '');
  assert.equal(placeLine({ state: 'fetching', complete: false }), '');
});

test('the Add dialog waits for a place and sends it; Make a copy offers the two full-copy places', () => {
  const vue = readFileSync(new URL('../src/components/OpenModels.vue', import.meta.url), 'utf8');
  assert.match(vue, /openModelsApi\.add\(row\.repo, place\.value, file\.value\)/);
  assert.match(vue, /:disabled="!quote \|\| quoting \|\| !!adding \|\| !place/);
  assert.match(vue, /place\.value = '';/);                         // nothing picked when the dialog opens
  assert.match(vue, /placeChoices\(copyQuote\.value, \{ only: \['platform', 'runpod'\] \}\)/);
});


// Owner, 2026-11-26: every model is listed; one this person may not add (not for commercial use, gated, no server yet)
// says why, from the server; a platform administrator's results come addable.
test('the server says per person whether a model may be added, and why not', () => {
  assert.equal(addRefusal({ addable: false, why_not: 'Not for commercial use: only a platform administrator adds it.', uses: ['train'] },
    { mayAdd: true }), 'Not for commercial use: only a platform administrator adds it.');
  assert.equal(addRefusal({ addable: true, gated: true, uses: ['deploy'] }, { mayAdd: true, gatedEnabled: false }), '');
  assert.equal(addRefusal({ addable: true, uses: ['deploy'] }, { mayAdd: false }), 'Adding a model needs the Train right in this workspace.');
});

test('a card says its kind and its size in words, never "0", and an admin with addable true has Add', async () => {
  const { kindLabel, sizeShown } = await import('../src/api/openModels.js');
  assert.equal(kindLabel('image_gen'), 'Image generation');
  assert.equal(kindLabel('video_gen'), 'Video generation');
  assert.equal(kindLabel('chat'), 'Chat');
  const { kindShown } = await import('../src/api/openModels.js');
  assert.equal(kindShown({ kind: 'photo', kind_label: 'Table model' }), 'Table model');      // the server's words first
  assert.equal(kindShown({ kind: 'photo' }), 'Photo');
  assert.equal(kindShown({ kind: 'photo', kind_label: 'Audio' }), 'Audio');                     // musicgen-small
  assert.equal(sizeShown({ size_label: '17.2 GB', size: '' }), '17.2 GB');
  assert.equal(sizeShown({ size: '0' }), 'size not known');
  assert.equal(sizeShown({ size: '' }), 'size not known');
  assert.equal(sizeShown({ size: '12B' }), '12B');
  const admin = { repo: 'Comfy-Org/Flux-1-Dev', addable: true, why_not: '', commercial: false, gated: false, uses: ['deploy'] };
  assert.equal(addRefusal(admin, { mayAdd: true }), '');
  const page = readFileSync(new URL('../src/components/OpenModels.vue', import.meta.url), 'utf8');
  assert.match(page, /sizeShown\(row\)/);
  assert.match(page, /kindShown\(row\)/);
  assert.doesNotMatch(page, /\{\{ row\.size \}\}/);
});

// 2026-11-30: a pinned library's parts carry their own licences (FASHN's human parser, NVIDIA non-commercial): the card
// says each as information next to the model's own, as text only.
test('the card shows each licence note of a model as text', () => {
  const component = readFileSync(new URL('../src/components/OpenModels.vue', import.meta.url), 'utf8');
  assert.match(component, /v-for="note in row\.licence_notes \|\| \[\]"/);
  assert.match(component, /data-test="om-licence-note">\{\{ note \}\}</);
});

// Owner, 2026-11-30: an added model's row says how far its fetch is, with a progress bar when there is a share.
test('an added model being fetched shows its fetch words and an accessible progress bar', () => {
  const component = readFileSync(new URL('../src/components/OpenModels.vue', import.meta.url), 'utf8');
  assert.match(component, /v-if="m\.state==='fetching' && m\.fetch_words"/);
  assert.match(component, /role="progressbar" :aria-valuenow="m\.fetch_percent"/);
  assert.match(component, /aria-live="polite">\{\{ m\.fetch_words \}\}/);
});

test('a Train page hands its kind\'s proven base model to Open models, read once (ADM-1462 A6)', async () => {
  const { askToAdd, takeAddAsk } = await import('../src/api/openModels.js');
  const kept = {};
  const store = { setItem: (k, v) => { kept[k] = v; }, getItem: k => kept[k] ?? null, removeItem: k => { delete kept[k]; } };
  const went = [];
  assert.equal(askToAdd('openai/whisper-tiny', { store, go: hash => went.push(hash) }), true);
  assert.deepEqual(went, ['models']);
  assert.equal(takeAddAsk(store), 'openai/whisper-tiny');
  assert.equal(takeAddAsk(store), '');                                   // read once
  assert.equal(askToAdd('not a repo', { store, go: hash => went.push(hash) }), false);
  assert.deepEqual(went, ['models']);                                    // nothing asked, nowhere to go
  kept['tmd.openmodels.add'] = '<script>';
  assert.equal(takeAddAsk(store), '');                                   // only a repository name is ever taken
});

test('a model whose weights are a pickle is offered on your own machines only, with nothing to fetch (ADM-1533)', async () => {
  const { placeChoices, quoteLines, placeLine, SEALED_HELP, SEALED_COST } = await import('../src/api/openModels.js');
  const price = { paid: false, sealed: true };
  const quote = { repo: 'a/b', name: 'b', publisher: 'a', price, sealed: { loader: 'sklearn', file: 'model.joblib', task: 'tabular-classification' },
    places: [{ value: 'machines', label: 'Your own machines', keeps: 'small', sealed: true, price },
      { value: 'platform', label: "AADML's platform machine", sealed: true, refused: 'Its weights are a Python pickle … never on AADML\'s platform machine.' },
      { value: 'runpod', label: 'RunPod', sealed: true, refused: 'Its weights are a Python pickle … never on RunPod.' }] };
  const [machines, platform, runpod] = placeChoices(quote);
  assert.deepEqual([machines.help, machines.price, machines.refused], [SEALED_HELP, SEALED_COST, '']);
  assert.ok(platform.refused.includes('pickle') && runpod.refused.includes('RunPod'));
  const lines = Object.fromEntries(quoteLines(quote).map(l => [l.label, l.value]));
  assert.equal(lines['Runs on'], 'Your own machines only');
  assert.equal(lines.Cost, SEALED_COST);
  assert.ok(!('Fetch' in lines));
  assert.match(placeLine({ sealed: { loader: 'sklearn' }, state: 'ready', complete: false }), /own machines/);
  assert.doesNotMatch(placeLine({ sealed: { loader: 'sklearn' }, state: 'ready', complete: false }), /Make a copy/);
});
