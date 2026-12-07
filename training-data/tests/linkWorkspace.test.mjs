import test from 'node:test';
import assert from 'node:assert/strict';
import { adoptLinkWorkspace, LINK_NOT_YOURS, LINK_UNCHECKED } from '../src/api/workspaces.js';

// A link that names its workspace (?ws=, ADM-1418): adopted before the page loads anything.
function memory(initial = {}) {
  const data = { ...initial };
  return { getItem: k => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); }, removeItem: k => { delete data[k]; }, data };
}
function addressBar(href) {
  const bar = { href, state: { keep: 1 }, replaced: null };
  return { where: { href }, history: { state: bar.state, replaceState: (state, _title, url) => { bar.replaced = { state, url }; } }, bar };
}
const LIST = { current: 10, workspaces: [
  { id: 10, name: 'Default', organization: { slug: 'me', name: 'Me' } },
  { id: 21, name: 'Sales', organization: { slug: 'acme', name: 'Acme' } },
] };

test('without ws nothing is read or changed', async () => {
  const { where, history, bar } = addressBar('https://aadml.com/dashboard/training-data/#projects');
  let asked = false;
  const out = await adoptLinkWorkspace({ where, history, list: async () => { asked = true; return LIST; }, store: memory() });
  assert.deepEqual(out, { switched: false, notice: '' });
  assert.equal(asked, false);
  assert.equal(bar.replaced, null);
});

test('a workspace the person can open becomes the selection, and ws leaves the address (the hash kept)', async () => {
  const { where, history, bar } = addressBar('https://aadml.com/dashboard/training-data/?ws=21#project/~5/annotate/3');
  const store = memory({ activeWorkspaceId: '10' });
  const out = await adoptLinkWorkspace({ where, history, list: async () => LIST, store });
  assert.deepEqual(out, { switched: true, notice: '' });
  assert.equal(store.data.activeWorkspaceId, '21');
  assert.equal(JSON.parse(store.data.activeWorkspace).name, 'Sales');
  assert.equal(JSON.parse(store.data.activeOrg).slug, 'acme');
  assert.equal(bar.replaced.url, '/dashboard/training-data/#project/~5/annotate/3');
  assert.deepEqual(bar.replaced.state, { keep: 1 });
});

test('already in that workspace: only the address changes', async () => {
  const { where, history, bar } = addressBar('https://aadml.com/dashboard/training-data/?ws=10&camera=x#deployments');
  const store = memory({ activeWorkspaceId: '10' });
  const out = await adoptLinkWorkspace({ where, history, list: async () => LIST, store });
  assert.deepEqual(out, { switched: false, notice: '' });
  assert.equal(store.data.activeWorkspace, undefined);
  assert.equal(bar.replaced.url, '/dashboard/training-data/?camera=x#deployments');
});

test('a workspace the person cannot open is said and nothing switches', async () => {
  const { where, history } = addressBar('https://aadml.com/dashboard/training-data/?ws=99');
  const store = memory({ activeWorkspaceId: '10' });
  const out = await adoptLinkWorkspace({ where, history, list: async () => LIST, store });
  assert.deepEqual(out, { switched: false, notice: LINK_NOT_YOURS });
  assert.equal(store.data.activeWorkspaceId, '10');
});

test('a list that cannot be read is said and nothing switches', async () => {
  const { where, history } = addressBar('https://aadml.com/dashboard/training-data/?ws=21');
  const store = memory({ activeWorkspaceId: '10' });
  const out = await adoptLinkWorkspace({ where, history, list: async () => { throw new Error('403'); }, store });
  assert.deepEqual(out, { switched: false, notice: LINK_UNCHECKED });
  assert.equal(store.data.activeWorkspaceId, '10');
});
