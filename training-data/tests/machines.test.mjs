import test from 'node:test';
import assert from 'node:assert/strict';
import { U } from './uuid.mjs';
import {
  machinesApi, machineState, capabilityLine, lastSeen, secondsLeft, expiryLine, containsSecret, commandFor, projectsLine,
  jobState, isActive, machineLabel, machineNameProblem, machinesLine,
} from '../src/api/machines.js';

const IMAGE = 'public.ecr.aws/r2c3x3w0/aadml-machine@sha256:' + 'a'.repeat(64);
const CODE = 'aadml_join_Zx9-abc';
// What POST workspace/machines/ answers (machines_api.py).
const added = {
  code: CODE,
  command: `docker run -d --name aadml-machine --restart unless-stopped --gpus all -v aadml-machine:/var/lib/aadml -v /var/run/docker.sock:/var/run/docker.sock -e AADML_URL=https://aadml.com -e AADML_JOIN=${CODE} ${IMAGE}`,
  command_cpu: `docker run -d --name aadml-machine --restart unless-stopped -v aadml-machine:/var/lib/aadml -v /var/run/docker.sock:/var/run/docker.sock -e AADML_URL=https://aadml.com -e AADML_JOIN=${CODE} ${IMAGE}`,
  expires_at: '2026-10-28T10:10:00Z', minutes: 10,
};

test('the command is shown with or without the GPU, and never when it would hold a key', () => {
  assert.ok(commandFor(added, true).includes('--gpus all'));
  assert.ok(!commandFor(added, false).includes('--gpus all'));
  assert.ok(commandFor(added).includes(`-e AADML_JOIN=${CODE}`));
  assert.equal(containsSecret(commandFor(added)), false);
  for (const leak of [' -e KEY=aadml_mk_abc', ' -e T=aadml_job_x', ' -H "Authorization: Bearer x"', ' AKIAABCDEFGHIJKLMNOP']) {
    assert.equal(commandFor({ ...added, command: added.command + leak }), '', leak);
  }
  assert.equal(commandFor({ command: 'curl https://x | sh' }), '');
  assert.equal(commandFor({ command: 'docker run x' }), '');                   // no join code: not the command
  assert.equal(commandFor(null), '');
});

test('the join code says how long it still works, once', () => {
  const now = Date.parse('2026-10-28T10:00:00Z');
  assert.equal(secondsLeft(added.expires_at, now), 600);
  assert.equal(expiryLine(added.expires_at, now), 'This code works for 10 more minutes, once.');
  assert.equal(expiryLine('2026-10-28T10:00:30Z', now), 'This code works for less than a minute more, once.');
  assert.equal(expiryLine('2026-10-28T09:59:00Z', now), 'This code has expired. Make a new one to add the machine.');
  assert.equal(secondsLeft('not a time', now), 0);
});

test('a machine is shown by its state, what it has and when it was last seen', () => {
  assert.deepEqual(machineState({ state: 'online' }), ['green', 'Online']);
  assert.deepEqual(machineState({ state: 'offline' }), ['neutral', 'Offline']);
  assert.equal(capabilityLine({ cpus: 8, memory_gb: 32, disk_gb: 200.5, gpus: [{ name: 'NVIDIA RTX 4090', memory_gb: 24 }] }),
    '8 CPUs, 32 GB memory, 200.5 GB free disk, NVIDIA RTX 4090 (24 GB)');
  assert.equal(capabilityLine({ cpus: 1, gpus: [] }), '1 CPU, no GPU');
  assert.equal(capabilityLine(null), 'no GPU');
  const now = Date.parse('2026-10-28T10:00:00Z');
  assert.equal(lastSeen('2026-10-28T09:59:40Z', now), 'Seen just now');
  assert.equal(lastSeen('2026-10-28T09:57:00Z', now), 'Seen 3 minutes ago');
  assert.equal(lastSeen('2026-10-28T08:59:00Z', now), 'Seen 1 hour ago');
  assert.equal(lastSeen(null, now), 'Not seen yet');
  assert.equal(projectsLine({ projects: [] }), 'Every project');
  assert.equal(projectsLine({ projects: [{ id: U(1), name: 'Leads' }, { id: U(2), name: 'Walls' }] }), 'Only Leads, Walls');
});

test('a job is shown in words', () => {
  assert.deepEqual(jobState({ state: 'queued', kind: 'serve' }), ['purple', 'Waiting for the machine']);
  assert.deepEqual(jobState({ state: 'running', kind: 'serve', health: { ok: true } }), ['green', 'Running']);
  assert.deepEqual(jobState({ state: 'running', kind: 'serve', health: { ok: false } }), ['neutral', 'Not answering']);
  assert.deepEqual(jobState({ state: 'running', kind: 'train' }), ['green', 'Training']);
  assert.deepEqual(jobState({ state: 'running', stopping: true }), ['neutral', 'Stopping']);
  assert.deepEqual(jobState({ state: 'uploaded' }), ['purple', 'Checking the result']);
  assert.equal(isActive({ state: 'running' }), true);
  assert.equal(isActive({ state: 'failed' }), false);
});

test('the calls: list, add, remove, projects, each to its own route with the CSRF token on writes', async () => {
  const seen = [];
  globalThis.document = { cookie: 'csrftoken=tok' };
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    seen.push({ url, init });
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({}) };
  };
  try {
    await machinesApi.list();
    await machinesApi.add({ machineName: 'TITAN' });
    await machinesApi.remove(U(7));
    await machinesApi.setProjects(U(7), [U(3)]);
    await machinesApi.rename(U(7), 'RTX 3070');
  } finally { globalThis.fetch = original; delete globalThis.document; }
  assert.deepEqual(seen.map(s => [s.init.method, s.url]), [
    ['GET', '/api/training-data/app/workspace/machines/'],
    ['POST', '/api/training-data/app/workspace/machines/'],
    ['POST', `/api/training-data/app/workspace/machines/${U(7)}/remove/`],
    ['POST', `/api/training-data/app/workspace/machines/${U(7)}/projects/`],
    ['PATCH', `/api/training-data/app/workspace/machines/${U(7)}/`],
  ]);
  assert.deepEqual(JSON.parse(seen[1].init.body), { machine_name: 'TITAN', projects: [] });
  assert.deepEqual(JSON.parse(seen[4].init.body), { machine_name: 'RTX 3070' });
  assert.equal(seen[4].init.headers['X-CSRFToken'], 'tok');
  assert.deepEqual(JSON.parse(seen[3].init.body), { projects: [U(3)] });
  assert.equal(seen[2].init.headers['X-CSRFToken'], 'tok');
});

test('only Git Bash gets MSYS_NO_PATHCONV=1; cmd, PowerShell, the Docker terminal and Linux or Mac get the command as written', async () => {
  const { commandForShell, defaultShell, SHELLS } = await import('../src/api/machines.js');
  const plain = commandFor(added, true);
  for (const shell of ['powershell', 'cmd', 'docker', 'unix']) {
    assert.equal(commandForShell(plain, shell), plain, shell);                   // in cmd and PowerShell the prefix is an error
  }
  assert.equal(commandForShell(plain, 'gitbash'), `MSYS_NO_PATHCONV=1 ${plain}`);  // 2026-11-10: the socket path was rewritten
  assert.ok(!/[\r\n]/.test(commandForShell(plain, 'powershell')));   // one line: no continuation characters to differ
  assert.equal(commandForShell('', 'gitbash'), '');
  assert.deepEqual(SHELLS.map(s => s.value), ['powershell', 'cmd', 'docker', 'gitbash', 'unix']);
  assert.equal(defaultShell('Win32'), 'powershell');
  assert.equal(defaultShell('Windows'), 'powershell');
  assert.equal(defaultShell('MacIntel'), 'unix');
  assert.equal(defaultShell('Linux x86_64'), 'unix');
});

test('the agent log (agent 1.9.3): its route, its empty words and when it last came', async () => {
  const { agentLogEmpty, agentLogUpdated, AGENT_LOG_LINES } = await import('../src/api/machines.js');
  const seen = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    seen.push({ url, init });
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ lines: [] }) };
  };
  try { await machinesApi.log(U(7)); await machinesApi.log(U(7), 50); } finally { globalThis.fetch = original; }
  assert.deepEqual(seen.map(s => [s.init.method, s.url]), [
    ['GET', `/api/training-data/app/workspace/machines/${U(7)}/log/?lines=${AGENT_LOG_LINES}`],
    ['GET', `/api/training-data/app/workspace/machines/${U(7)}/log/?lines=50`],
  ]);
  assert.match(agentLogEmpty({ lines: [] }, { agent_version: '1.9.2' }), /^This machine sends its log from agent 1\.9\.3\. It runs 1\.9\.2/);
  assert.match(agentLogEmpty({ lines: [] }, { agent_version: '1.9.3' }), /next heartbeat/);
  assert.equal(agentLogEmpty({ lines: ['x'] }, { agent_version: '1.9.3' }), '');
  const now = Date.parse('2026-11-27T10:05:00Z');
  assert.equal(agentLogUpdated('2026-11-27T10:03:00Z', now), 'Updated 2 minutes ago');
  assert.equal(agentLogUpdated(null, now), '');
});

test("a machine is named by the server's label, and only a row from before it by its id", () => {
  assert.equal(machineLabel({ name: '3198bb631340', label: 'TITAN (3198bb)' }), 'TITAN (3198bb)');
  assert.equal(machineLabel({ name: '3198bb631340' }), '3198bb631340');
  assert.equal(machineLabel(null), '');
  assert.equal(machinesLine([{ name: '3198bb631340', label: 'TITAN (3198bb)', state: 'offline' }])[1], 'TITAN (3198bb) is offline.');
});

test('a machine name is plain printable text of 1 to 40 characters', () => {
  assert.equal(machineNameProblem(' TITAN '), '');
  assert.equal(machineNameProblem('x'.repeat(40)), '');
  assert.match(machineNameProblem(''), /Give the machine a name/);
  assert.match(machineNameProblem('   '), /Give the machine a name/);
  assert.match(machineNameProblem('x'.repeat(41)), /at most 40 characters/);
  for (const bad of ['TI' + String.fromCharCode(10) + 'TAN', 'TI' + String.fromCharCode(9) + 'TAN', 'a' + String.fromCharCode(0) + 'b', 'a' + String.fromCharCode(0x85) + 'b']) assert.match(machineNameProblem(bad), /plain text/, JSON.stringify(bad));
});

// ── "Projects it works for" (backend machines_api.machine_projects) ──
import { projectChoices, projectsToSave, projectsSaid, projectsChosen, TRASHED_NOTE } from '../src/api/machines.js';

test('the checklist is the workspace projects the person sees, then the machine\'s other chosen ones, never dropped', () => {
  const page = [{ id: U(1), name: 'Leads' }, { id: U(2), name: 'Support bot' }];
  assert.deepEqual(projectChoices(page, { projects: [] }), [
    { id: U(1), name: 'Leads', trashed: false, hidden: false }, { id: U(2), name: 'Support bot', trashed: false, hidden: false }]);
  assert.deepEqual(projectChoices(page, { projects: [{ id: U(2), name: 'Support bot' }, { id: U(9), name: 'Private' }] }), [
    { id: U(1), name: 'Leads', trashed: false, hidden: false }, { id: U(2), name: 'Support bot', trashed: false, hidden: false }, { id: U(9), name: 'Private', trashed: false, hidden: true }]);
  assert.deepEqual(projectChoices(null, null), []);
  assert.deepEqual(projectChoices([{ id: null, name: 'x' }, null], { projects: [null] }), []);
});

test('Save sends [] for every project, the chosen ids otherwise, and nothing while none is chosen', () => {
  assert.deepEqual(projectsToSave('every', [U(1), U(2)]), []);
  assert.deepEqual(projectsToSave('only', [U(2), U(1), U(2)]), [U(2), U(1)]);
  assert.equal(projectsToSave('only', []), null);                  // [] would mean every project: not sent
  assert.equal(projectsToSave('only', ['x', 0, -3]), null);
  assert.equal(projectsToSave('only', [2, '1']), null);           // a whole number names no project (ADM-1452)
});

test('the saved choice is said in words', () => {
  assert.equal(projectsSaid({ label: 'TITAN (3198bb)', projects: [] }), 'TITAN (3198bb) works for every project.');
  assert.equal(projectsSaid({ label: 'TITAN (3198bb)', projects: [{ id: U(1), name: 'Leads' }, { id: U(2), name: 'Walls' }] }),
    'TITAN (3198bb) works only for Leads, Walls.');
});

test('a project it was limited to that is now in the Trash is named so, never ticked, and never widens the limit', () => {
  const machine = { label: 'TITAN (3198bb)', projects: [{ id: U(1), name: 'Leads', trashed: false }, { id: U(7), name: 'Old walls', trashed: true }] };
  assert.equal(projectsLine(machine), 'Only Leads, Old walls (in the Trash)');
  assert.equal(projectsSaid(machine), 'TITAN (3198bb) works only for Leads, Old walls (in the Trash).');
  assert.deepEqual(projectChoices([{ id: U(1), name: 'Leads' }], machine), [
    { id: U(1), name: 'Leads', trashed: false, hidden: false }, { id: U(7), name: 'Old walls', trashed: true, hidden: false }]);
  assert.deepEqual(projectsChosen(machine), [U(1)]);                        // ticked to begin with: not the trashed one
  assert.deepEqual(projectsToSave('only', projectsChosen(machine)), [U(1)]);
  // Limited only to trashed projects: nothing is ticked and nothing may be saved until a project or Every project is chosen.
  assert.equal(projectsToSave('only', projectsChosen({ projects: [{ id: U(7), name: 'Old walls', trashed: true }] })), null);
  assert.equal(TRASHED_NOTE, "A project in the Trash is taken off this machine's list when you save.");
});

test('a machine row says an image downloaded ahead is AADML\'s program, with its progress (agent 1.10.2)', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/components/MachinesPanel.vue', import.meta.url), 'utf8');
  assert.ok(source.includes('v-if="m.prefetch"'));
  assert.ok(source.includes('{{ m.prefetch.text }}'));
  assert.ok(source.includes('role="status"'));
  assert.ok(/<progress v-if="m\.prefetch\.state === 'downloading'/.test(source));
});
