import test from 'node:test';
import assert from 'node:assert/strict';
import { readDeepLink, findProject } from '../src/api/notifications.js';
import { toCard } from '../src/api/training.js';

const P5 = '5a5a5a5a-0000-4000-8000-000000000005';
const P9 = '9a9a9a9a-0000-4000-8000-000000000009';

test('a notification link names the project, its page and the assignment (a sequence number)', () => {
  assert.deepEqual(readDeepLink(`#project/${P5}/annotate/1`), { ref: P5, page: 'annotate', assignment: 1 });
  assert.deepEqual(readDeepLink('#project/leads/annotate'), { ref: 'leads', page: 'annotate', assignment: null });
  assert.deepEqual(readDeepLink(`project/${P9}/train`), { ref: P9, page: 'train', assignment: null });
  for (const other of ['#projects', '#notifications', '', '#project/', `#project/${P5}`, `#project/${P5}/annotate/x`, '#project/a/b/1/2']) {
    assert.equal(readDeepLink(other), null, other);
  }
});

test('the project is found by its own address or by its UUID; the old "~<number>" address names nothing', () => {
  const own = toCard({ ref: 'leads', id: P5, name: 'Leads' });
  const shared = toCard({ ref: P9, id: P9, name: 'Orders' });
  assert.equal(own.serverId, P5);
  assert.equal(findProject([own, shared], 'leads'), own);
  assert.equal(findProject([own, shared], P5), own);            // a notification names the project by its UUID
  assert.equal(findProject([own, shared], P9), shared);
  assert.equal(findProject([own, shared], '7a7a7a7a-0000-4000-8000-000000000007'), null);
  assert.equal(findProject([own, shared], '~5'), null);         // the old address is gone (ADM-1452)
  assert.equal(findProject([own, shared], '5'), null);
  assert.equal(findProject([], P5), null);
});

test('an invite link token is read from the address only when it looks like one', async () => {
  const { joinToken, emailsOf } = await import('../src/api/members.js');
  assert.equal(joinToken('?join=AbC_def-0123456789xyzABCDEFGH'), 'AbC_def-0123456789xyzABCDEFGH');
  assert.equal(joinToken('?join=short'), '');
  assert.equal(joinToken('?join=<script>alert(1)</script>aaaaaaaaaaaaaa'), '');
  assert.equal(joinToken(''), '');
  assert.deepEqual(emailsOf('a@x.com, b@y.com;c@z.com\nd@w.com  '), ['a@x.com', 'b@y.com', 'c@z.com', 'd@w.com']);
  assert.deepEqual(emailsOf(''), []);
});
