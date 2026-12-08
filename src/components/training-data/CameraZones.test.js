// @vitest-environment jsdom
// Phase A of the smart camera (SMART_CAMERA_AI_PLAN.md; backend camera_zones_api.py, ready_detector.py): drawing a
// camera's zones and privacy masks, what an event matched, and what a stream sends now that the ready detector, SAM 3
// and listening are steps of its workflow (ADM-1448 D4).
// Camera rules are gone (ADM-1448): what a rule did is a step of a camera workflow; the Zones tab stays.
import { mount, flushPromises } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls = [];
vi.mock('../../../training-data/src/api/client.js', async (real) => {
  const actual = await real();
  return { ...actual, apiFetch: vi.fn(async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', body: init.body });
    if (url.endsWith('/zones/') && (init.method || 'GET') === 'GET') {
      return { zones: [{ id: ZONE, name: 'Desk 1', kind: 'zone', kind_label: 'Zone', anchor: 'center', points: [[0, 0], [0.5, 0], [0.5, 0.5]] }],
        may: { change: true }, anchors: [{ key: 'bottom', label: 'Where it stands' }, { key: 'center', label: 'Its middle' }] };
    }
    if (url.endsWith('/zones/') && init.method === 'POST') {
      return { said: 'Privacy mask "Privacy mask 1" is saved.', zones: [], may: { change: true } };
    }
    return {};
  }) };
});
import CameraZones from '../../../training-data/src/components/CameraZones.vue';
import * as streaming from '../../../training-data/src/api/streaming.js';
import { chargeText, matchedText, streamingApi, streamWhat, zonePoint, zoneProblems, zoneSvgPoints } from '../../../training-data/src/api/streaming.js';
const ZONE = '00000000-0000-4000-8000-000000000004';
const ZONES_CAMERA = '00000000-0000-4000-8000-000000000007';
const CAMERA = '00000000-0000-4000-8000-000000000003';
const WORKFLOW = '00000000-0000-4000-8000-000000000005';
const EVENT_8 = '00000000-0000-4000-8000-000000000008';
const EVENT_9 = '00000000-0000-4000-8000-000000000009';

const SOURCE = { id: ZONES_CAMERA, name: 'Office', thumbnail_url: '' };

describe('the zone helpers', () => {
  it('keep a clicked point inside the picture, as fractions', () => {
    expect(zonePoint(50, 25, 200, 100)).toEqual([0.25, 0.25]);
    expect(zonePoint(-5, 130, 200, 100)).toEqual([0, 1]);
    expect(zoneSvgPoints([[0.25, 0.5], [1, 0]])).toBe('250,500 1000,0');
  });
  it('say what a shape lacks before it is saved', () => {
    expect(zoneProblems({ name: '', kind: 'zone', points: [] })).toEqual({ name: 'Name the shape.', points: 'Click at least three points on the picture.' });
    expect(zoneProblems({ name: 'Door', kind: 'line', points: [[0, 0]] }).points).toMatch(/two points/);
    expect(zoneProblems({ name: 'Desk', kind: 'zone', points: [[0, 0], [1, 0], [1, 1]] })).toEqual({});
  });
  it('say where an event matched', () => {
    expect(matchedText({ matched: { person: 1, zone: 'Desk 1' } })).toBe('person 1 in Desk 1');
    expect(matchedText({ matched: { wall: 2 } })).toBe('wall 2');
  });
});

describe('a stream runs a workflow, never the ready detector or SAM 3 of its own (ADM-1448 D4)', () => {
  beforeEach(() => { calls.length = 0; });
  it('sends the workflow and skip_still, and drops a detector or names an older caller hands in', async () => {
    await streamingApi.start({ project: 'leads', workflow: WORKFLOW, fps: 1, source: CAMERA, detector: 'rfdetr-nano', skipStill: true });
    expect(calls[0].body).toEqual({ project: 'leads', workflow: WORKFLOW, fps: 1, source: CAMERA, continuous: false, skip_still: true });
    await streamingApi.start({ project: 'leads', workflow: WORKFLOW, fps: 1, source: CAMERA, find: 'person, red helmet' });
    expect(calls[1].body).toEqual({ project: 'leads', workflow: WORKFLOW, fps: 1, source: CAMERA, continuous: false });
  });
  it('names what runs and what an hour of it is', () => {
    expect(streamWhat({ workflow: { id: WORKFLOW, name: 'People', version: 2 } })).toBe('Workflow: People v2');
    expect(chargeText({ fps: 2 })).toMatch(/^Each frame is charged by the workflow's paid steps.*7,200 frames an hour/);
  });
});

describe('the Zones tab', () => {
  beforeEach(() => { calls.length = 0; });
  it('lists the shapes and draws a privacy mask from three clicks', async () => {
    const w = mount(CameraZones, { props: { source: SOURCE }, global: { stubs: { UiButton: { template: '<button v-bind="$attrs"><slot/></button>' } } } });
    await flushPromises();
    expect(w.find('.cz-list').text()).toContain('Desk 1');
    await w.findAll('button').find(b => b.text().includes('Privacy mask')).trigger('click');
    const board = w.find('.cz-board');
    board.element.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 });
    for (const [x, y] of [[10, 10], [90, 10], [90, 90]]) await board.trigger('click', { clientX: x, clientY: y });
    expect(w.text()).toContain('3 points');
    await w.find('form.cz-form').trigger('submit');
    await flushPromises();
    const added = calls.find(c => c.method === 'POST');
    expect(added.url).toMatch(new RegExp(`video-sources/${ZONES_CAMERA}/zones/$`));
    expect(added.body).toEqual({ name: 'Privacy mask 1', kind: 'mask', points: [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9]] });
  });
  it('does not save a zone of two points', async () => {
    const w = mount(CameraZones, { props: { source: SOURCE }, global: { stubs: { UiButton: { template: '<button v-bind="$attrs"><slot/></button>' } } } });
    await flushPromises();
    await w.findAll('button').find(b => b.text().trim() === 'Zone').trigger('click');
    const board = w.find('.cz-board');
    board.element.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 });
    await board.trigger('click', { clientX: 10, clientY: 10 });
    await board.trigger('click', { clientX: 50, clientY: 10 });
    await w.find('form.cz-form').trigger('submit');
    await flushPromises();
    expect(calls.some(c => c.method === 'POST')).toBe(false);
    expect(w.text()).toContain('Click at least three points');
  });
});

describe('what an event matched', () => {
  it('says what a timed or a line event matched', () => {
    expect(matchedText({ matched: { person: 0, zone: 'Desk 1', seconds: 600 } })).toBe('person 0 in Desk 1 for 10 min');
    expect(matchedText({ matched: { person: 1, line: 'Door', direction: 'in', track: 3 } })).toBe('person 1 across Door (in)');
  });
});

describe('camera rules are gone (ADM-1448)', () => {
  it('the page has no rules API, rule form or ready-made rules left', () => {
    for (const name of ['streamRules', 'ruleForm', 'ruleBody', 'ruleProblems', 'ruleKinds', 'ruleText', 'ruleClasses', 'RULE_KINDS', 'RULE_ALERTS', 'RULE_AI']) {
      expect(streaming[name], name).toBeUndefined();
    }
  });
  it('the Zones tab says a saved zone or line is picked in a camera workflow step', async () => {
    const w = mount(CameraZones, { props: { source: SOURCE }, global: { stubs: { UiButton: { template: '<button v-bind="$attrs"><slot/></button>' } } } });
    await flushPromises();
    expect(w.text()).toContain("can be picked in a camera workflow's In zone, Time in zone or Line counter step");
    expect(w.text()).not.toMatch(/\brules?\b/i);
    expect(w.findAll('a').find(a => a.text() === 'Build a camera workflow').attributes('href')).toBe('#help/td-zones-rules');
  });
});

describe('searching the camera events (Phase E)', () => {
  it('asks with only the filters that are set, and places each event on its camera strip', async () => {
    const { eventQuery, timelineDots } = await import('../../../training-data/src/api/streaming.js');
    expect(eventQuery({ q: ' empty desk ', camera: CAMERA, unusual: true, page: 2 })).toBe(`q=empty+desk&camera=${CAMERA}&unusual=1&page=2`);
    expect(eventQuery({})).toBe('');
    const dots = timelineDots({ since: '2026-11-20T00:00:00Z', until: '2026-11-21T00:00:00Z',
      cameras: [{ id: CAMERA, name: 'Office', events: [{ id: EVENT_9, at: '2026-11-20T12:00:00Z', name: 'intrusion', unusual: true },
        { id: EVENT_8, at: '2026-11-20T06:00:00Z', rule: 'person seen' }] }] });
    // Each dot says its event's name (an event kept from before camera workflows: its rule's words).
    expect(dots).toEqual([{ id: CAMERA, name: 'Office', dots: [expect.objectContaining({ id: EVENT_9, left: 50, unusual: true, name: 'intrusion' }),
      expect.objectContaining({ id: EVENT_8, left: 25, unusual: false, name: 'person seen' })] }]);
  });
  it('the Events view searches and shows Find similar', async () => {
    const { default: CameraEvents } = await import('../../../training-data/src/components/CameraEvents.vue');
    mount(CameraEvents, { global: { stubs: { UiButton: { template: '<button v-bind="$attrs"><slot/></button>' } } } });
    await flushPromises();
    expect(calls.some(c => c.url.includes('/workspace/stream-events/'))).toBe(true);
    expect(calls.some(c => c.url.includes('/workspace/stream-events/timeline/'))).toBe(true);
  });
});

describe('Phase G: listening is a step of the workflow', () => {
  beforeEach(() => { calls.length = 0; });
  it('sends the listening consent alone, never listen or a sound model', async () => {
    await streamingApi.start({ project: 'leads', workflow: WORKFLOW, fps: 1, source: CAMERA, listen: true, soundModel: 'ast-audioset', listenConsent: true });
    expect(calls[0].body).toMatchObject({ workflow: WORKFLOW, listen_consent: true });
    expect(calls[0].body).not.toHaveProperty('listen');
    expect(calls[0].body).not.toHaveProperty('sound_model');
    await streamingApi.start({ project: 'leads', workflow: WORKFLOW, fps: 1, source: CAMERA });
    expect(calls[1].body).not.toHaveProperty('listen_consent');
  });
});
