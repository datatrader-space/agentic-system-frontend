// @vitest-environment jsdom
// Live view over WebRTC (training-data/src/api/whep.js, ADM-843 item 3): the offer goes only to the relay's own
// /live-watch/ address with the view token as a Bearer header; a refusal, a missing track or a wrong address leaves
// nothing open, and the session is ended when the page closes it.
import { describe, expect, it, vi } from 'vitest';
import { whepAddress, whepOpen } from '../../../training-data/src/api/whep.js';

const SESSION = '/live-watch/src9f9f9f9f000040008000000000000009/whep/0f1e2d3c-4b5a-6978-8a9b-0c1d2e3f4a5b';

function fakePeer({ sendTrack = true } = {}) {
  const made = [];
  class Peer {
    constructor(config) {
      this.config = config; this.handlers = {}; this.closed = false; this.iceGatheringState = 'complete';
      this.connectionState = 'new'; made.push(this);
    }
    addTransceiver(kind, options) { this.transceiver = { kind, options }; }
    addEventListener(name, fn) { (this.handlers[name] ||= []).push(fn); }
    removeEventListener() {}
    async createOffer() { return { type: 'offer', sdp: 'v=0 offer' }; }
    async setLocalDescription(d) { this.localDescription = d; }
    async setRemoteDescription(d) {
      this.remoteDescription = d;
      if (sendTrack) setTimeout(() => (this.handlers.track || []).forEach(fn => fn({ streams: ['the-stream'] })), 0);
    }
    getReceivers() { return []; }
    close() { this.closed = true; }
    lose() { this.connectionState = 'failed'; (this.handlers.connectionstatechange || []).forEach(fn => fn()); }
  }
  return { Peer, made };
}

function fakeFetch(status = 201, location = SESSION) {
  return vi.fn(async (url, init) => ({
    status, headers: { get: name => (name === 'Location' ? location : null) }, text: async () => 'v=0 answer', url, init,
  }));
}

describe('whepAddress', () => {
  it('takes only the relay\'s own offer address', () => {
    expect(whepAddress('/live-watch/src9f9f9f9f000040008000000000000009/whep')).toBe('/live-watch/src9f9f9f9f000040008000000000000009/whep');
    for (const bad of ['https://evil.example/live-watch/src9f9f9f9f000040008000000000000009/whep', '/live-watch/src9f9f9f9f000040008000000000000009a/whep', '/live-publish/src9f9f9f9f000040008000000000000009/whip',
      '//evil/live-watch/src9f9f9f9f000040008000000000000009/whep', '/live-watch/src9/whep', null, 7]) expect(whepAddress(bad)).toBe('');
  });
});

describe('whepOpen', () => {
  it('offers to receive one video track, with the token as a Bearer header, and ends the session on close', async () => {
    const { Peer, made } = fakePeer();
    const fetchImpl = fakeFetch();
    const opened = await whepOpen({ url: '/live-watch/src9f9f9f9f000040008000000000000009/whep', token: 'view-token', Peer, fetchImpl });
    expect(opened.stream).toBe('the-stream');
    expect(made[0].transceiver).toEqual({ kind: 'video', options: { direction: 'recvonly' } });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('/live-watch/src9f9f9f9f000040008000000000000009/whep');
    expect(init.headers).toEqual({ 'Content-Type': 'application/sdp', Authorization: 'Bearer view-token' });
    expect(made[0].remoteDescription).toEqual({ type: 'answer', sdp: 'v=0 answer' });
    opened.close();
    expect(made[0].closed).toBe(true);
    expect(fetchImpl.mock.calls[1]).toEqual([SESSION, { method: 'DELETE' }]);
  });

  it('is refused with nothing left open, and never asks another address', async () => {
    const { Peer, made } = fakePeer();
    await expect(whepOpen({ url: '/live-watch/src9f9f9f9f000040008000000000000009/whep', token: 't', Peer, fetchImpl: fakeFetch(401) }))
      .rejects.toMatchObject({ code: 'refused', status: 401 });
    expect(made[0].closed).toBe(true);
    const fetchImpl = fakeFetch();
    await expect(whepOpen({ url: 'https://evil.example/x', token: 't', Peer, fetchImpl })).rejects.toMatchObject({ code: 'no_address' });
    expect(fetchImpl).not.toHaveBeenCalled();
    await expect(whepOpen({ url: '/live-watch/src9f9f9f9f000040008000000000000009/whep', token: 't', Peer: undefined, fetchImpl })).rejects.toMatchObject({ code: 'unsupported' });
  });

  it('gives up when no video arrives in time, and never DELETEs a session address that is not the relay\'s', async () => {
    const { Peer, made } = fakePeer({ sendTrack: false });
    const fetchImpl = fakeFetch(201, 'https://evil.example/session');
    await expect(whepOpen({ url: '/live-watch/src9f9f9f9f000040008000000000000009/whep', token: 't', Peer, fetchImpl, timeoutMs: 20 }))
      .rejects.toMatchObject({ code: 'no_video' });
    expect(made[0].closed).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);                              // no DELETE to that address
  });

  it('says when the connection is lost while it plays', async () => {
    const { Peer, made } = fakePeer();
    const opened = await whepOpen({ url: '/live-watch/src9f9f9f9f000040008000000000000009/whep', token: 't', Peer, fetchImpl: fakeFetch() });
    const lost = vi.fn();
    opened.onLost(lost);
    made[0].lose();
    expect(lost).toHaveBeenCalledTimes(1);
    opened.close();
    made[0].lose();
    expect(lost).toHaveBeenCalledTimes(1);                                   // closed by the page: not "lost"
  });
});
