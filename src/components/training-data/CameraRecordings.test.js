// @vitest-environment jsdom
// The Deployments page's Recordings tab (the owner, 2026-11-18): every kept recording, a removed camera's too, with a
// camera filter; Play asks for new links when the list is older than 10 minutes; a recording the browser cannot play
// says so with its download; an Admin deletes one after confirming.
import { mount, flushPromises } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const DOCK = '00000000-0000-4000-8000-000000000009';
const GATE = '00000000-0000-4000-8000-000000000004';

// A recording and a camera are named by their UUIDs (ADM-1452); `n` is the old number, kept in the links' file names.
const recId = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const REC = (n, source, removed = false, minute = 10) => ({
  id: recId(n), source: { id: source, name: source === GATE ? 'Gate' : 'Dock', removed },
  started_at: `2026-11-18T14:${minute}:00+00:00`, ended_at: `2026-11-18T14:${minute + 5}:00+00:00`, seconds: 300,
  bytes: 80 * 1024 ** 2, kept_until: '2026-11-25T14:10:00+00:00',
  play_url: `https://bucket.example/rec-${n}.mp4?sig=${calls.list.length}`, download_url: `https://bucket.example/rec-${n}.mp4?dl=1`,
  thumbnail_url: n === 3 ? 'https://bucket.example/rec-3.jpg?sig=1' : null,
  motion: n === 2,                                         // a burst of motion (ADM-1350), not a 5-minute window
});
const calls = { list: [], removed: [], restored: [] };
let mayDelete = true;
let making = null;                                            // the recording being made (``live``), if any
vi.mock('../../../training-data/src/api/streaming.js', async (real) => {
  const actual = await real();
  return { ...actual, recordingsApi: {
    list: vi.fn(async options => {
      calls.list.push(options);
      const all = [REC(3, DOCK, false, 20), REC(2, GATE, true, 15), REC(1, GATE, true, 10)].map(r => (
        calls.removed.includes(r.id) && !calls.restored.includes(r.id)
          ? { ...r, deletion: { on: '2026-12-03T08:00:00+00:00', since: '2026-11-19T08:00:00+00:00', reason: 'deleted' } } : { ...r, deletion: null }));
      let rows = options.source ? all.filter(r => String(r.source.id) === String(options.source)) : all;
      if (options.state === 'scheduled') rows = rows.filter(r => r.deletion);
      return { recordings: rows, count: rows.length, offset: 0, stored_bytes: 240 * 1024 ** 2, limit_bytes: 50 * 1024 ** 3,
        grace_days: 14, scheduled: all.filter(r => r.deletion).length,
        cameras: [{ id: DOCK, name: 'Dock', removed: false, recordings: 1, bytes: 1 }, { id: GATE, name: 'Gate', removed: true, recordings: 2, bytes: 2 }],
        may: { delete: mayDelete }, live: making ? [making] : [], recording_cameras: making ? 1 : 0 };
    }),
    remove: vi.fn(async id => { calls.removed.push(id); return { deleted: id, said: 'The recording is deleted on 03 Dec 2026. Until then it can be restored.' }; }),
    restore: vi.fn(async id => { calls.restored.push(id); return { said: 'The recording is restored.' }; }),
  } };
});
import CameraRecordings from '../../../training-data/src/components/CameraRecordings.vue';

const button = (w, text) => w.findAll('button').find(b => b.text().includes(text));

describe('the Recordings tab', () => {
  beforeEach(() => { calls.list = []; calls.removed = []; calls.restored = []; mayDelete = true; making = null; });
  afterEach(() => { vi.useRealTimers(); });

  it("lists every recording, a removed camera's marked, and filters by camera", async () => {
    const w = mount(CameraRecordings);
    await flushPromises();
    const items = w.findAll('.recs-list li');
    expect(items).toHaveLength(3);
    expect(items[1].text()).toContain('Gate');
    expect(items[1].text()).toContain('Removed');
    expect(items[0].text()).not.toContain('Removed');
    expect(items[1].text()).toContain('Motion');                // a recording on motion says so
    expect(items[0].text()).not.toContain('Motion');
    expect(items[0].text()).toContain('18 Nov 2026, 14:20 to 14:25 UTC');
    expect(items[0].text()).toContain('Kept until 25 Nov 2026');
    expect(w.text()).toContain('240.0 MB of 50.0 GB kept');
    const options = w.findAll('select')[0].findAll('option').map(o => o.text());
    expect(options).toEqual(['All cameras', 'Dock: 1 recording', 'Gate (removed): 2 recordings']);
    await w.find('select').setValue(GATE);
    await flushPromises();
    expect(calls.list.at(-1).source).toBe(GATE);
    expect(w.findAll('.recs-list li')).toHaveLength(2);
  });

  it('plays with the links it has, and asks for new ones when the list is older than 10 minutes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-19T07:00:00Z'));
    const w = mount(CameraRecordings);
    await flushPromises();
    await button(w, 'Play').trigger('click');
    await flushPromises();
    expect(calls.list).toHaveLength(1);
    expect(w.find('video').attributes('src')).toBe('https://bucket.example/rec-3.mp4?sig=1');
    vi.setSystemTime(new Date('2026-11-19T07:11:00Z'));                     // 11 minutes later
    await button(w, 'Play').trigger('click');
    await flushPromises();
    expect(calls.list).toHaveLength(2);                                     // new links first
    expect(w.find('video').attributes('src')).toBe('https://bucket.example/rec-3.mp4?sig=2');
  });

  it('says a recording the browser cannot play, with its download', async () => {
    const w = mount(CameraRecordings);
    await flushPromises();
    await button(w, 'Play').trigger('click');
    await flushPromises();
    await w.find('video').trigger('error');
    expect(w.text()).toContain('could not be played in this browser');
    expect(w.find('.recs-player a').attributes('href')).toBe('https://bucket.example/rec-3.mp4?dl=1');
  });

  it('an Admin deletes one after confirming: it stays listed 14 days, free, and Cancel deletion restores it', async () => {
    const w = mount(CameraRecordings);
    await flushPromises();
    expect(w.text()).toContain('kept 14 more days, free, and can be restored');
    const del = () => w.findAll('.recs-danger')[0];
    await del().trigger('click');
    expect(calls.removed).toEqual([]);                                      // asks first
    expect(del().text()).toContain('Delete? Kept 14 days first');
    await del().trigger('click');
    await flushPromises();
    expect(calls.removed).toEqual([recId(3)]);
    expect(w.text()).toContain('Until then it can be restored');
    const items = w.findAll('.recs-list li');
    expect(items).toHaveLength(3);                                          // still listed
    expect(items[0].classes()).toContain('waiting');
    expect(items[0].text()).toContain('Deletes on 3 Dec 2026');
    expect(items[0].text()).toContain('Scheduled for deletion: deleted by a person');
    expect(items[0].find('.recs-danger').exists()).toBe(false);
    await w.findAll('select')[1].setValue('scheduled');
    await flushPromises();
    expect(calls.list.at(-1).state).toBe('scheduled');
    expect(w.findAll('.recs-list li')).toHaveLength(1);
    await w.find('.recs-restore').trigger('click');
    await flushPromises();
    expect(calls.restored).toEqual([recId(3)]);
    expect(w.text()).toContain('The recording is restored.');
    mayDelete = false;
    const other = mount(CameraRecordings);
    await flushPromises();
    expect(other.findAll('.recs-danger')).toHaveLength(0);
  });

  it('shows each recording as a video card: its picture, its length, and a silent preview while pointed at', async () => {
    const w = mount(CameraRecordings);
    await flushPromises();
    const card = w.get(`[data-test="rec-card-${recId(3)}"]`);
    expect(card.get('[data-test="rec-picture"]').attributes('src')).toBe('https://bucket.example/rec-3.jpg?sig=1');
    expect(card.get('[data-test="rec-length"]').text()).toBe('5:00');
    expect(w.get(`[data-test="rec-card-${recId(2)}"]`).find('[data-test="rec-picture"]').exists()).toBe(false);   // none yet: a plain card
    expect(card.find('[data-test="rec-preview"]').exists()).toBe(false);
    await card.get('button.recs-thumb').trigger('mouseenter');
    const preview = card.get('[data-test="rec-preview"]');
    expect(preview.attributes('src')).toContain('rec-3.mp4');
    expect(preview.element.muted).toBe(true);                                   // a preview is silent
    preview.element.play = vi.fn(async () => {});
    await preview.trigger('loadeddata');
    expect(preview.element.play).toHaveBeenCalled();                            // started once loaded
    await card.get('button.recs-thumb').trigger('mouseleave');
    expect(card.find('[data-test="rec-preview"]').exists()).toBe(false);
    // A picture that did not load is asked for twice more (a connection reset, live 2026-11-23), then the icon.
    vi.useFakeTimers();
    for (const wait of [1000, 2000]) {
      await card.get('[data-test="rec-picture"]').trigger('error');
      expect(card.find('[data-test="rec-picture"]').exists()).toBe(true);
      vi.advanceTimersByTime(wait);
      await flushPromises();
    }
    await card.get('[data-test="rec-picture"]').trigger('error');               // a picture that cannot be shown
    expect(card.find('[data-test="rec-picture"]').exists()).toBe(false);
    vi.useRealTimers();
    await card.get('button.recs-thumb').trigger('click');                       // the picture plays it above
    await flushPromises();
    expect(w.get('.recs-player video').attributes('src')).toContain('rec-3.mp4');
  });

  it('lists the recording being made first, its length growing, and asks again every few seconds while it is made', async () => {
    vi.useFakeTimers();
    making = { id: `live-${DOCK}`, live: true, source: { id: DOCK, name: 'Dock', removed: false }, started_at: '2026-11-24T06:40:00+00:00',
      ended_at: '2026-11-24T06:40:10+00:00', seconds: 10, motion: true, deletion: null, thumbnail_url: null,
      play_url: '/api/training-data/app/workspace/recordings/live/t1/' };
    const w = mount(CameraRecordings);
    await flushPromises();
    let card = w.get(`[data-test="rec-card-live-${DOCK}"]`);
    expect(w.findAll('.recs-list li')[0].attributes('data-test')).toBe(`rec-card-live-${DOCK}`);   // first
    expect(card.get('[data-test="rec-live"]').text()).toBe('Recording');
    expect(card.get('[data-test="rec-length"]').text()).toBe('0:10');
    expect(card.text()).toContain('06:40 UTC to now');
    expect(card.text()).toContain('Being recorded');
    expect(card.findAll('button').some(b => b.classes().includes('recs-danger'))).toBe(false);   // not deleted while made
    expect(card.find('a[href*="dl="]').exists()).toBe(false);
    making = { ...making, ended_at: '2026-11-24T06:40:20+00:00', seconds: 20 };
    const asked = calls.list.length;
    vi.advanceTimersByTime(5000);
    await flushPromises();
    expect(calls.list.length).toBe(asked + 1);
    card = w.get(`[data-test="rec-card-live-${DOCK}"]`);
    expect(card.get('[data-test="rec-length"]').text()).toBe('0:20');
    // Played: what is recorded so far; it keeps playing when the list asks again.
    await card.get('button.recs-thumb').trigger('click');
    await flushPromises();
    expect(w.get('.recs-player video').attributes('src')).toBe('/api/training-data/app/workspace/recordings/live/t1/');
    making = null;                                              // it ended: kept, and no camera records any more
    vi.advanceTimersByTime(5000);
    await flushPromises();
    expect(w.find(`[data-test="rec-card-live-${DOCK}"]`).exists()).toBe(false);
    expect(w.find('.recs-player video').exists()).toBe(true);
    const after = calls.list.length;
    vi.advanceTimersByTime(30000);
    await flushPromises();
    expect(calls.list.length).toBe(after);                      // nothing records: not asked again
    w.unmount();
  });
});
