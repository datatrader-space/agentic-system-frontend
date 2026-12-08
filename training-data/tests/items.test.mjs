import test from 'node:test';
import assert from 'node:assert/strict';
import { U } from './uuid.mjs';
import { itemsApi, itemsQuery, activeSpeakers, fileColumns } from '../src/api/items.js';

// Every call goes through apiFetch with the workspace header and the CSRF token; the fake fetch records what is sent.
function recording(answer = { ok: true }, status = 200) {
  const calls = [];
  globalThis.localStorage = { getItem: key => ({ activeWorkspaceId: U(7), activeWorkspace: JSON.stringify({ id: U(7), name: 'W' }) })[key] ?? null };
  globalThis.document = { cookie: 'csrftoken=tok' };
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(answer), { status, headers: { 'content-type': 'application/json' } });
  };
  return calls;
}

test('the items list asks only the filters given; "none" and "unassigned" are the server\'s empty values', () => {
  assert.equal(itemsQuery(), '');
  assert.equal(itemsQuery({ state: 'done', page: 2 }), '?state=done&page=2');
  assert.equal(itemsQuery({ state: 'none' }), '?state=');
  assert.equal(itemsQuery({ split: 'unassigned' }), '?split=');
  assert.equal(itemsQuery({ split: 'val', page: 1 }), '?split=val');
});

test('a label is posted with its action, and an upload is multipart with only the fields given', async () => {
  const calls = recording({ state: 'done', faults: [], document: {} });
  await itemsApi.label('leads', 'abc', { labels: ['spam'] }, 'done');
  assert.equal(calls[0].url, '/api/training-data/app/projects/leads/items/abc/label/');
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].init.body), { labels: ['spam'], action: 'done' });
  assert.equal(calls[0].init.headers['X-Workspace-ID'], U(7));
  assert.equal(calls[0].init.headers['X-CSRFToken'], 'tok');
  const file = new File([new Uint8Array([1, 2])], 'a.wav', { type: 'audio/wav' });
  await itemsApi.addFile('leads', file, { origin: 'customer', consent_source: '', speaker: 'sp1', label: { target: 'price', problem: 'regression' } });
  const body = calls[1].init.body;
  assert.ok(body instanceof FormData);
  assert.equal(body.get('origin'), 'customer');
  assert.equal(body.has('consent_source'), false);            // an empty field is not sent
  assert.equal(body.get('speaker'), 'sp1');
  assert.deepEqual(JSON.parse(body.get('label')), { target: 'price', problem: 'regression' });
  assert.equal(body.get('file').name, 'a.wav');
});

test('the routes of speakers, label files and the class-folder import', async () => {
  const calls = recording({ speaker: { id: 's' }, file: { id: 'f' } });
  await itemsApi.recordSpeaker('p', 'Sara', 'self');
  await itemsApi.revokeSpeaker('p', 's-1');
  await itemsApi.labelFile('p', new File(['x'], 'd.png'), 'depth');
  await itemsApi.classFolders('p', new File(['x'], 'c.zip'), { origin: 'customer', approve: '1' });
  await itemsApi.import('p', new File(['x'], 't.csv'), { origin: 'customer' });
  assert.deepEqual(calls.map(c => c.url), ['/api/training-data/app/projects/p/speakers/', '/api/training-data/app/projects/p/speakers/s-1/revoke/',
    '/api/training-data/app/projects/p/label-files/', '/api/training-data/app/projects/p/photos/import/class-folders/', '/api/training-data/app/projects/p/items/import/']);
  assert.deepEqual(JSON.parse(calls[0].init.body), { speaker_name: 'Sara', basis: 'self' });
  assert.equal(calls[2].init.body.get('role'), 'depth');
  assert.equal(calls[3].init.body.get('archive').name, 'c.zip');
});

test("a refusal comes back in the server's own words with the field it is about", async () => {
  recording({ error: "A voice project takes a recording only with its speaker's recorded consent.", field: 'speaker' }, 409);
  await assert.rejects(itemsApi.addFile('p', new File(['x'], 'v.wav'), { origin: 'customer' }),
    e => e.status === 409 && e.field === 'speaker' && /recorded consent/.test(e.message));
});

test('a table’s columns are read from its file’s first line, and the download stops there', async () => {
  let pulled = 0; let cancelled = false; const seen = [];
  const chunks = ['date,"sales, total"', ',shop\n2026-01-01,4,a\n', 'never read'];
  const fetcher = async (url, init) => {
    seen.push({ url, init });
    const body = new ReadableStream({ pull(controller) { const next = chunks[pulled++]; if (next === undefined) controller.close(); else controller.enqueue(new TextEncoder().encode(next)); }, cancel() { cancelled = true; } });
    return new Response(body, { status: 200 });
  };
  assert.deepEqual(await fileColumns('https://s3.example/t.csv?sig=1', fetcher), ['date', 'sales, total', 'shop']);
  assert.equal(cancelled, true);                            // the rest of the file is not downloaded
  assert.equal(seen[0].init.credentials, 'omit');          // the signed link only: no cookie of AADML goes to storage
});

test('a file that cannot be read for its columns is said in words', async () => {
  await assert.rejects(fileColumns('', async () => new Response('')), /link is not here/);
  await assert.rejects(fileColumns('u', async () => new Response('gone', { status: 403 })), /storage answered 403/);
  await assert.rejects(fileColumns('u', async () => { throw new TypeError('Failed to fetch'); }), /could not be downloaded/);
  await assert.rejects(fileColumns('u', async () => new Response('\n1,2\n')), /names no columns/);
});

test('only speakers whose consent is not revoked can take recordings', () => {
  assert.deepEqual(activeSpeakers([{ id: 'a', revoked: false }, { id: 'b', revoked: true }]).map(r => r.id), ['a']);
  assert.deepEqual(activeSpeakers(null), []);
});
