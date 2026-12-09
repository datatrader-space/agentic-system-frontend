// @vitest-environment jsdom
// Live view WebRTC first (LiveView.vue, ADM-843 item 3): with a ``whep`` address the camera plays over WebRTC and the
// page says "Live"; when WebRTC does not play, the HLS playlist plays instead and the page says it is a few seconds
// behind; without a ``whep`` address (the relay's WebRTC is off) HLS plays as before.
import { mount, flushPromises } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const players = [];
vi.mock('hls.js', () => {
  class Hls {
    static isSupported() { return true; }
    constructor() { this.handlers = {}; players.push(this); }
    on(name, fn) { this.handlers[name] = fn; }
    loadSource() {}
    attachMedia() {}
    destroy() { this.destroyed = true; }
  }
  Hls.Events = { MANIFEST_PARSED: 'manifestParsed', ERROR: 'error', LEVEL_LOADED: 'levelLoaded' };
  return { default: Hls };
});
const whep = { open: vi.fn() };
vi.mock('../../live/whep.js', async (real) => ({
  ...(await real()), whepOpen: (...args) => whep.open(...args), webrtcSupported: () => true,
}));
const live = vi.fn();
vi.mock('../../../training-data/src/api/streaming.js', async (real) => ({ ...(await real()), videoSources: { live: (...args) => live(...args) } }));
import LiveView from '../../../training-data/src/components/LiveView.vue';
import AnnotatedPlayer from '../../live/AnnotatedPlayer.vue';

const ANSWER = { playlist: '/live/src9f9f9f9f000040008000000000000009/index.m3u8', whep: '/live-watch/src9f9f9f9f000040008000000000000009/whep', token: 'view-token', expires_in: 300, ready: true };

beforeEach(() => {
  window.HTMLMediaElement.prototype.play = vi.fn(async function play() { this.dispatchEvent(new Event('playing')); });
  window.HTMLMediaElement.prototype.pause = vi.fn();
});
afterEach(() => { players.length = 0; live.mockReset(); whep.open.mockReset(); });

function mountView() {
  return mount(LiveView, { props: { source: { id: 9, name: 'Dock', kind: 'url', address: 'rtsp://cam.example.com/x' }, inline: true } });
}

describe('live view, WebRTC first', () => {
  it('plays over WebRTC with the view token and says it is live', async () => {
    live.mockResolvedValue(ANSWER);
    const close = vi.fn();
    whep.open.mockResolvedValue({ stream: {}, close, onLost: () => {} });
    const w = mountView();
    await flushPromises();
    expect(whep.open).toHaveBeenCalledWith(expect.objectContaining({ url: '/live-watch/src9f9f9f9f000040008000000000000009/whep', token: 'view-token' }));
    expect(players).toHaveLength(0);                                          // no HLS player made
    expect(w.find('[data-test="ap-mode"]').text()).toBe('Live');
    w.unmount();
    expect(close).toHaveBeenCalled();                                         // the session ends with the page
  });

  it('plays the HLS playlist when WebRTC does not play, and says it is a few seconds behind', async () => {
    live.mockResolvedValue(ANSWER);
    whep.open.mockRejectedValue(Object.assign(new Error('refused'), { code: 'refused' }));
    const w = mountView();
    await flushPromises();
    expect(players).toHaveLength(1);
    await w.find('video').trigger('playing');
    expect(w.find('[data-test="ap-mode"]').text()).toBe('Live, a few seconds behind');
    w.unmount();
  });

  it('stays on WebRTC when frames are decoded though the browser holds the playing event back', async () => {
    window.HTMLMediaElement.prototype.play = vi.fn(async () => {});          // no 'playing' event (a background tab)
    vi.useFakeTimers();
    try {
      live.mockResolvedValue(ANSWER);
      const receiver = { track: { kind: 'video' }, getStats: async () => new Map([['v', { type: 'inbound-rtp', framesDecoded: 3 }]]) };
      whep.open.mockResolvedValue({ stream: {}, close: vi.fn(), onLost: () => {}, receivers: () => [receiver] });
      const w = mountView();
      await vi.advanceTimersByTimeAsync(600);                                 // two frame checks, far below the limit
      expect(players).toHaveLength(0);                                        // never fell back to HLS
      expect(w.find('[data-test="ap-mode"]').text()).toBe('Live');
      w.unmount();
    } finally { vi.useRealTimers(); }
  });

  it('falls back to HLS only when nothing was decoded within 10 seconds', async () => {
    window.HTMLMediaElement.prototype.play = vi.fn(async () => {});
    vi.useFakeTimers();
    try {
      live.mockResolvedValue(ANSWER);
      const receiver = { track: { kind: 'video' }, getStats: async () => new Map([['v', { type: 'inbound-rtp', framesDecoded: 0 }]]) };
      const close = vi.fn();
      whep.open.mockResolvedValue({ stream: {}, close, onLost: () => {}, receivers: () => [receiver] });
      const w = mountView();
      await vi.advanceTimersByTimeAsync(9000);
      expect(players).toHaveLength(0);                                        // still waiting for WebRTC at 9 s
      await vi.advanceTimersByTimeAsync(1500);
      expect(close).toHaveBeenCalled();
      expect(players).toHaveLength(1);                                        // then the HLS stream
      w.unmount();
    } finally { vi.useRealTimers(); }
  });

  it('plays HLS as before when no WebRTC address is given', async () => {
    live.mockResolvedValue({ ...ANSWER, whep: null });
    const w = mountView();
    await flushPromises();
    expect(whep.open).not.toHaveBeenCalled();
    expect(players).toHaveLength(1);
    w.unmount();
  });
});

// ADM-1517: one player for the camera page, the stream page and the Workflow Builder; the stream page shows the JSON of
// the frame whose boxes are on the video.
describe('live view, the shared player and the frame JSON', () => {
  it('plays through the shared AnnotatedPlayer', async () => {
    live.mockResolvedValue({ ...ANSWER, whep: null });
    const w = mountView();
    await flushPromises();
    expect(w.findComponent(AnnotatedPlayer).props('source')).toMatchObject({ kind: 'live', playlist: ANSWER.playlist });
    expect(w.findComponent(AnnotatedPlayer).props('token')).toBe('view-token');
    w.unmount();
  });

  it('shows the JSON of the frame on the video when asked (the stream page)', async () => {
    live.mockResolvedValue({ ...ANSWER, whep: null });
    const w = mount(LiveView, { props: { source: { id: 9, name: 'Dock', kind: 'url', address: 'rtsp://cam.example.com/x' }, inline: true,
      streamId: '7a7a7a7a-0000-4000-8000-000000000007', showJson: true } });
    await flushPromises();
    expect(w.get('[data-test="lv-json"]').text()).toContain('No frame answered yet');
    w.findComponent(AnnotatedPlayer).vm.$emit('frame', { type: 'frame', frame: 4, wall: 1, objects: [{ class: 'cup' }] });
    await flushPromises();
    expect(w.get('[data-test="lv-json"] h4').text()).toContain('Frame 5');
    const body = JSON.parse(w.get('.lv-json-body').text());
    expect(body).toEqual({ frame: 4, wall: 1, objects: [{ class: 'cup' }] });
    w.unmount();
  });
});
