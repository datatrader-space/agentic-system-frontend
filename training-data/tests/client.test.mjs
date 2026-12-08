import test from 'node:test';
import assert from 'node:assert/strict';
import { apiFetch, activeWorkspace, readCookie, signInUrl, ApiError } from '../src/api/client.js';
import { loadSession, signOut, initialsOf } from '../src/api/session.js';
import { isUuid, keptUuid, keptRef } from '../src/ids.js';

const reply = (body, status = 200, type = 'application/json') => new Response(body, { status, headers: { 'Content-Type': type } });
const memory = (entries = {}) => {
  const data = new Map(Object.entries(entries));
  return { getItem: k => (data.has(k) ? data.get(k) : null), clear: () => data.clear(), size: () => data.size };
};
// Every id is a UUID (ADM-1452).
const W7 = '7a7a7a7a-0000-4000-8000-000000000007';
const W8 = '8a8a8a8a-0000-4000-8000-000000000008';
const U3 = '3a3a3a3a-0000-4000-8000-000000000003';
const ws = memory({ activeWorkspaceId: W7, activeWorkspace: JSON.stringify({ id: W7, name: 'Northrays Vision' }) });

test('a read sends the session cookie and the AADML workspace, never a token', async () => {
  await apiFetch('/thing', { store: ws, fetchImpl: async (url, options) => {
    assert.equal(url, '/api/thing');
    assert.equal(options.method, 'GET');
    assert.equal(options.credentials, 'same-origin');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers['X-Workspace-ID'], W7);
    assert.equal(options.headers.Authorization, undefined);
    assert.equal(options.headers['X-CSRFToken'], undefined);
    return reply('{"ok":true}');
  } });
});

test('a write carries the CSRF token from the cookie and a JSON body', async () => {
  await apiFetch('/thing', { method: 'post', body: { a: 1 }, store: memory(), cookies: 'x=1; csrftoken=abc%3D; y=2', fetchImpl: async (_, options) => {
    assert.equal(options.method, 'POST');
    assert.equal(options.headers['X-CSRFToken'], 'abc=');
    assert.equal(options.headers['Content-Type'], 'application/json');
    assert.equal(options.body, '{"a":1}');
    assert.equal(options.headers['X-Workspace-ID'], undefined);
    return reply('{}');
  } });
});

test('failures carry the status and only the server short message', async () => {
  await assert.rejects(apiFetch('/x', { store: memory(), fetchImpl: async () => reply('{"error":"Not yours.","field":"project"}', 403) }),
    e => e instanceof ApiError && e.status === 403 && e.code === 'forbidden' && e.message === 'Not yours.' && e.field === 'project');
  await assert.rejects(apiFetch('/x', { store: memory(), fetchImpl: async () => reply('Traceback secret', 500, 'text/plain') }),
    e => e.code === 'server' && !e.message.includes('secret'));
  await assert.rejects(apiFetch('/x', { store: memory(), fetchImpl: async () => reply('<html>login</html>', 200, 'text/html') }), { code: 'format' });
  // A gateway's page while AADML restarts (502/504, not JSON): "did not answer", never "refused"; its body never shown.
  await assert.rejects(apiFetch('/x', { store: memory(), fetchImpl: async () => reply('<html>502 Bad Gateway</html>', 502, 'text/html') }),
    e => e.code === 'server' && e.status === 502 && e.message === 'AADML did not answer just now. Try again in a moment.');
  await assert.rejects(apiFetch('/x', { store: memory(), fetchImpl: async () => reply('<html>no</html>', 404, 'text/html') }),
    e => e.message === 'The request was refused.');
  await assert.rejects(apiFetch('/x', { store: memory(), fetchImpl: async () => { throw new TypeError('redirect'); } }), { code: 'network' });
});

test("the server's own code is kept apart from how the request failed", async () => {
  await assert.rejects(apiFetch('/x', { store: memory(), fetchImpl: async () => reply('{"error":"A GPU is starting.","code":"starting"}', 503) }),
    e => e.code === 'server' && e.serverCode === 'starting' && e.message === 'A GPU is starting.');
  await assert.rejects(apiFetch('/x', { store: memory(), fetchImpl: async () => reply('{"error":"No."}', 409) }),
    e => e.serverCode === undefined);
});

test('workspace comes only from the AADML selection; a stale saved name is not shown', () => {
  assert.deepEqual(activeWorkspace(ws), { id: W7, name: 'Northrays Vision' });
  assert.equal(activeWorkspace(memory()), null);
  assert.deepEqual(activeWorkspace(memory({ activeWorkspaceId: W8, activeWorkspace: JSON.stringify({ id: W7, name: 'Old' }) })), { id: W8, name: '' });
  assert.equal(readCookie('csrftoken', 'csrftokenx=1'), '');
});

test('a workspace id kept from before the release (a whole number) is dropped: no request carries it', async () => {
  const old = memory({ activeWorkspaceId: '7', activeWorkspace: JSON.stringify({ id: 7, name: 'Northrays Vision' }) });
  assert.equal(activeWorkspace(old), null);
  await apiFetch('/thing', { store: old, fetchImpl: async (_, options) => {
    assert.equal(options.headers['X-Workspace-ID'], undefined);
    return reply('{}');
  } });
  assert.equal(activeWorkspace(memory({ activeWorkspaceId: 'not-a-uuid' })), null);
});

test('a value kept in this browser names something only when it is a UUID; an old project address is dropped', () => {
  assert.equal(isUuid(W7), true);
  assert.equal(isUuid(7), false);
  assert.equal(isUuid('7'), false);
  assert.equal(keptUuid(W7), W7);
  for (const old of ['7', '12', '', null, undefined, 'abc']) assert.equal(keptUuid(old), '', String(old));
  assert.equal(keptRef('leads'), 'leads');
  assert.equal(keptRef(W7), W7);
  for (const old of ['~5', '~12', '', null]) assert.equal(keptRef(old), '', String(old));
});

test('the login link returns to this exact page', () => {
  assert.equal(signInUrl({ pathname: '/dashboard/training-data/', search: '', hash: '#upload' }), '/login?next=%2Fdashboard%2Ftraining-data%2F%23upload');
});

test('start-up: a signed-in person, with name, initials and workspace; nothing private kept', async () => {
  const s = await loadSession({ store: ws, fetchImpl: async () => reply(JSON.stringify({ user: { id: U3, full_name: 'Sajid ur Rehman', username: 'sajid', email: 'a@b.c', is_platform_admin: true } })) });
  assert.deepEqual(s, { signedIn: true, user: { id: U3, name: 'Sajid ur Rehman', initials: 'SU' }, workspace: { id: W7, name: 'Northrays Vision', initials: 'NV' } });
  const p = await loadSession({ store: memory(), fetchImpl: async () => reply('{"user":{"id":"4a4a4a4a-0000-4000-8000-000000000004","full_name":"","username":"lab1"}}') });
  assert.equal(p.user.name, 'lab1');
  assert.deepEqual(p.workspace, { id: null, name: 'Personal Mode', initials: 'PM' });
});

test('start-up: 401 and 403 mean signed out; other failures are errors', async () => {
  for (const status of [401, 403]) assert.deepEqual(await loadSession({ store: memory(), fetchImpl: async () => reply('{"detail":"x"}', status) }), { signedIn: false });
  await assert.rejects(loadSession({ store: memory(), fetchImpl: async () => reply('{"user":{"id":0}}') }), { code: 'schema' });
  // A whole-number id is not an answer of this AADML (ADM-1452).
  await assert.rejects(loadSession({ store: memory(), fetchImpl: async () => reply('{"user":{"id":3,"username":"sajid"}}') }), { code: 'schema' });
  await assert.rejects(loadSession({ store: memory(), fetchImpl: async () => reply('down', 502, 'text/plain') }), { code: 'server' });
});

test('sign out clears the browser only after the server ends the session', async () => {
  const store = memory({ activeWorkspaceId: W7 }); let went = '';
  await signOut({ store, session: memory(), cookies: undefined, go: u => { went = u; }, fetchImpl: async (url, o) => { assert.equal(url, '/api/auth/logout'); assert.equal(o.method, 'POST'); return reply('{"success":true}'); } });
  assert.equal(went, '/login'); assert.equal(store.size(), 0);
  const kept = memory({ activeWorkspaceId: W7 }); went = '';
  await assert.rejects(signOut({ store: kept, session: memory(), go: u => { went = u; }, fetchImpl: async () => reply('{"error":"no"}', 500) }));
  assert.equal(went, ''); assert.equal(kept.size(), 1);
});

test('initials', () => {
  assert.equal(initialsOf('ali'), 'A'); assert.equal(initialsOf('  '), '?'); assert.equal(initialsOf('a b c'), 'AB');
});
