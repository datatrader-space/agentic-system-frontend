// @vitest-environment jsdom
// "Add video source", Webcam (ADM-1448, CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md §10.7): the computer's own camera. The tab
// lists the computer's cameras, needs a name and the consent, opens the chosen camera, adds the source as the phone kind
// with device "webcam", and sends it with the SAME WHIP publish a phone camera uses (the real publish() here, over a
// stand-in RTCPeerConnection and fetch, as the phone tests do). Stop ends the session and the camera; closing the
// window does too. It says it sends only while the tab stays open.
import { mount, flushPromises } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const SECRET = 'Web_cam-0123456789xyzABCDEFGHIJKLMNOPQRSTUV';
const SECRET2 = 'Web_cam-second-token-ABCDEFGHIJKLMNOPQRSTU';
const SESSION = '0b6c1a2e-1111-4222-8333-944455556666';
const WEBCAM = token => ({ whip: '/live-publish/src5f5f5f5f000040008000000000000015/whip', token, expires_at: '2026-12-04T09:00:00Z', video: {}, note: '' });
const added = []; const restarted = [];
const WEBCAM_CAMERA = '00000000-0000-4000-8000-000000000015';
vi.mock('../../../training-data/src/api/streaming.js', async (real) => {
  const actual = await real();
  return {
    ...actual,
    videoSources: {
      ...actual.videoSources,
      list: vi.fn(async () => ({ sources: [], summary: {}, limits: { sources: 10, streams: 2 }, may: { add: true } })),
      add: vi.fn(async body => {
        added.push(body);
        return { said: 'Desk webcam is saved.', source: { id: WEBCAM_CAMERA, name: 'Desk webcam', kind: 'phone', device: 'webcam', webcam: WEBCAM(SECRET) } };
      }),
    },
  };
});
// Each Start after the first asks the camera's start address for a fresh token (the server's webcam_start).
vi.mock('../../../training-data/src/api/client.js', async (real) => ({
  ...(await real()),
  apiFetch: vi.fn(async (path, init) => {
    restarted.push({ path, method: init?.method });
    return { said: 'Started.', source: { id: WEBCAM_CAMERA, name: 'Desk webcam', kind: 'phone', device: 'webcam', webcam: WEBCAM(SECRET2) } };
  }),
}));
vi.mock('../../../training-data/src/api/machines.js', async (real) => ({
  ...(await real()), machinesApi: { list: vi.fn(async () => ({ machines: [] })) },
}));
import VideoSources from '../../../training-data/src/components/VideoSources.vue';
import { webcamBody, webcamTargetOf } from '../../../training-data/src/api/webcam.js';

const DialogStub = { props: ['open', 'title'], emits: ['close'], template: '<div v-if="open" class="dlg"><slot /></div>' };

// The browser: two cameras (named once one is allowed), a stand-in RTCPeerConnection, and fetch for the WHIP calls.
let browser;
function fakeBrowser({ refuse = false } = {}) {
  const b = { asked: [], stopped: [], pcs: [], calls: [], allowed: false };
  const devices = () => [
    { kind: 'videoinput', deviceId: 'cam-a', label: b.allowed ? 'Built-in camera' : '' },
    { kind: 'audioinput', deviceId: 'mic', label: '' },
    { kind: 'videoinput', deviceId: 'cam-b', label: b.allowed ? 'USB camera' : '' },
  ];
  b.mediaDevices = {
    enumerateDevices: vi.fn(async () => devices()),
    getUserMedia: vi.fn(async constraints => {
      b.asked.push(constraints);
      if (refuse) throw Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' });
      b.allowed = true;
      const track = { kind: 'video', id: constraints.video.deviceId?.exact || 'default', stop: () => { b.stopped.push(track); } };
      return { getVideoTracks: () => [track], getTracks: () => [track] };
    }),
  };
  class PC {
    constructor() { this.iceGatheringState = 'complete'; this.connectionState = 'new'; this.listeners = {}; this.closed = false; b.pcs.push(this); }
    addEventListener(name, fn) { this.listeners[name] = fn; }
    removeEventListener() {}
    addTransceiver(track, init) { this.track = track; this.init = init; this.sender = { track, replaceTrack: vi.fn(async t => { this.sender.track = t; }) }; return { sender: this.sender }; }
    async createOffer() { return { type: 'offer', sdp: 'OFFER' }; }
    async setLocalDescription(d) { this.localDescription = d; }
    async setRemoteDescription(d) { this.remoteDescription = d; }
    close() { this.closed = true; }
    connect() { this.connectionState = 'connected'; this.listeners.connectionstatechange?.(); }
  }
  b.fetch = vi.fn(async (url, init) => {
    b.calls.push({ url, init });
    return { status: 201, text: async () => 'v=0\r\na=rtpmap:96 H264/90000\r\n', headers: { get: n => (n === 'Location' ? `/live-publish/src5f5f5f5f000040008000000000000015/whip/${SESSION}` : null) } };
  });
  Object.defineProperty(globalThis.navigator, 'mediaDevices', { value: b.mediaDevices, configurable: true });
  vi.stubGlobal('RTCPeerConnection', PC);
  vi.stubGlobal('RTCRtpSender', { getCapabilities: () => ({ codecs: [{ mimeType: 'video/H264', sdpFmtpLine: 'packetization-mode=1' }] }) });
  vi.stubGlobal('fetch', b.fetch);
  return b;
}
beforeEach(() => { added.length = 0; restarted.length = 0; HTMLMediaElement.prototype.play = vi.fn(async () => {}); });
afterEach(() => { vi.unstubAllGlobals(); delete globalThis.navigator.mediaDevices; });

async function openWebcamTab() {
  const w = mount(VideoSources, { attachTo: document.body, global: { stubs: { UiDialog: DialogStub, LiveView: true, VideoSourcePage: true } } });
  await flushPromises();
  w.vm.openAdd();
  await flushPromises();
  await w.find('#vs-way-webcam').trigger('click');
  await flushPromises();
  return w;
}
const startButton = w => w.findAll('button').find(b => b.text().includes('Start webcam'));
const stopButton = w => w.findAll('button').find(b => b.text().trim() === 'Stop');

describe('adding a webcam', () => {
  it('lists the computer\'s cameras, says it sends only while the tab is open, and needs a name and the consent', async () => {
    browser = fakeBrowser();
    const w = await openWebcamTab();
    expect(w.find('#vs-way-webcam').text()).toBe('Webcam');
    expect(w.findAll('#wc-camera option').map(o => o.text())).toEqual(["The browser's choice", 'Camera 1', 'Camera 2']);
    expect(w.text()).toContain('It sends only while this tab stays open');
    await startButton(w).trigger('click');
    await flushPromises();
    expect(w.find('#wc-name-error').text()).toBe('Give the source a name.');
    expect(w.find('#wc-consent-error').text()).toContain('Confirm you own this camera');
    expect(browser.mediaDevices.getUserMedia).not.toHaveBeenCalled();     // nothing opened, nothing added
    expect(added).toEqual([]);
    w.unmount();
  });

  it('Start opens the chosen camera, adds it as a phone camera with device "webcam", and sends it with the phone\'s WHIP publish', async () => {
    browser = fakeBrowser();
    const w = await openWebcamTab();
    await w.find('#wc-camera').setValue('cam-b');
    await w.find('#wc-name').setValue('Desk webcam');
    await w.find('#wc-consent').setValue(true);
    await startButton(w).trigger('click');
    await flushPromises();
    expect(browser.asked[0]).toMatchObject({ video: { deviceId: { exact: 'cam-b' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    expect(added).toEqual([{ name: 'Desk webcam', kind: 'phone', device: 'webcam', consent: true }]);
    expect(restarted).toEqual([]);                                         // the add answered the first token
    // The real publish(): the offer goes to the camera's WHIP address with the camera's token as the Bearer credential.
    const [post] = browser.calls;
    expect(post.url).toBe('/live-publish/src5f5f5f5f000040008000000000000015/whip');
    expect(post.init).toMatchObject({ method: 'POST', body: 'OFFER', credentials: 'omit', headers: { Authorization: `Bearer ${SECRET}` } });
    const [pc] = browser.pcs;
    expect(pc.track.id).toBe('cam-b');
    expect(pc.init.direction).toBe('sendonly');
    expect(w.text()).toContain('Connecting to AADML');
    pc.connect();
    await flushPromises();
    expect(w.text()).toContain('Sending to AADML. Keep this tab open.');
    expect(w.text()).toContain('Desk webcam is saved.');
    expect(w.findAll('#wc-camera option').map(o => o.text())).toEqual(["The browser's choice", 'Built-in camera', 'USB camera']);
    expect(w.html()).not.toContain(SECRET);                                // the secret is never on the page

    // Stop ends the session at the relay and lets the camera go.
    await stopButton(w).trigger('click');
    await flushPromises();
    expect(pc.closed).toBe(true);
    expect(browser.calls[1]).toMatchObject({ url: `/live-publish/src5f5f5f5f000040008000000000000015/whip/${SESSION}`, init: { method: 'DELETE' } });
    expect(browser.stopped.map(t => t.id)).toEqual(['cam-b']);
    expect(w.text()).toContain('Stopped. Nothing is sent.');

    // Start again sends the same camera with a FRESH token from its start address: nothing is added twice.
    await startButton(w).trigger('click');
    await flushPromises();
    expect(added).toHaveLength(1);
    expect(restarted).toEqual([{ path: `/training-data/app/workspace/video-sources/${WEBCAM_CAMERA}/webcam/`, method: 'POST' }]);
    expect(browser.pcs).toHaveLength(2);
    expect(browser.calls[2].init.headers).toMatchObject({ Authorization: `Bearer ${SECRET2}` });
    w.unmount();
    expect(browser.pcs[1].closed).toBe(true);                             // closing the window stops it
  });

  it('another camera picked while sending goes on the same session', async () => {
    browser = fakeBrowser();
    const w = await openWebcamTab();
    await w.find('#wc-name').setValue('Desk webcam');
    await w.find('#wc-consent').setValue(true);
    await startButton(w).trigger('click');
    await flushPromises();
    const [pc] = browser.pcs;
    pc.connect();
    await flushPromises();
    await w.find('#wc-camera').setValue('cam-a');
    await flushPromises();
    expect(pc.sender.replaceTrack).toHaveBeenCalledTimes(1);
    expect(pc.sender.track.id).toBe('cam-a');
    expect(browser.stopped.map(t => t.id)).toEqual(['default']);          // the camera it sent before is let go
    expect(browser.pcs).toHaveLength(1);
    w.unmount();
  });

  it('a camera the browser refuses is said; nothing is added', async () => {
    browser = fakeBrowser({ refuse: true });
    const w = await openWebcamTab();
    await w.find('#wc-name').setValue('Desk webcam');
    await w.find('#wc-consent').setValue(true);
    await startButton(w).trigger('click');
    await flushPromises();
    expect(w.text()).toContain('The camera was not allowed.');
    expect(added).toEqual([]);
    expect(browser.calls).toEqual([]);
    w.unmount();
  });
});

describe('the webcam\'s one API place', () => {
  it('adds the phone kind with device "webcam", and sends with the webcam whip and token of the answer only', () => {
    expect(webcamBody({ name: ' Desk ', consent: true, project: 'p1' })).toEqual({ name: 'Desk', kind: 'phone', device: 'webcam', project: 'p1', consent: true });
    expect(webcamTargetOf({ webcam: WEBCAM(SECRET) })).toEqual({ whipUrl: '/live-publish/src5f5f5f5f000040008000000000000015/whip', secret: SECRET });
    expect(webcamTargetOf({ webcam: { ...WEBCAM(SECRET), whip: 'https://evil.example.com/whip' } })).toBeNull();
    expect(webcamTargetOf({ webcam: { whip: '/live-publish/src5f5f5f5f000040008000000000000015/whip' } })).toBeNull();
    expect(webcamTargetOf({})).toBeNull();
  });
});
