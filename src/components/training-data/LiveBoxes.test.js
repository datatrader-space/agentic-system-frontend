// @vitest-environment jsdom
// The running stream's boxes on the live video (training-data/src/api/liveBoxes.js, ADM-843 items 8-10): each frame's
// boxes are drawn at the moment the video shows it (the server clock against the video's own delay), moved along their
// tracks between answers; how far behind the answers are is said; the socket sends its token first and reconnects.
import { describe, expect, it, vi } from 'vitest';
import { BoxTimeline, colourOf, openLiveResults, pictureRect } from '../../../training-data/src/api/liveBoxes.js';

const frame = (wall, objects, sent = wall + 0.2) => ({ type: 'frame', wall, sent, objects });

describe('BoxTimeline', () => {
  it('corrects the browser clock by the smallest gap seen', () => {
    const t = new BoxTimeline();
    t.add(frame(100, []), 105.5);                            // the browser is 5 s ahead, plus 0.3 s on the way
    t.add(frame(101, []), 106.25);
    expect(t.offset).toBeCloseTo(5.05, 5);
    expect(t.shownAt(0.5, 106.55)).toBeCloseTo(101, 5);
  });

  it('moves a tracked box toward its next place between two answers', () => {
    const t = new BoxTimeline();
    t.add(frame(10, [{ class: 'person', track: 3, box: [0.1, 0.1, 0.2, 0.2] }]), 10.2);
    t.add(frame(10.2, [{ class: 'person', track: 3, box: [0.3, 0.1, 0.4, 0.2] }]), 10.4);
    const [box] = t.boxesAt(10.1);
    expect(box.box[0]).toBeCloseTo(0.2, 5);
    expect(t.boxesAt(10.05)[0].box[0]).toBeCloseTo(0.15, 5);
  });

  it('draws nothing far from any answer, and keeps an untracked box as it is', () => {
    const t = new BoxTimeline();
    t.add(frame(10, [{ class: 'cup', box: [0.1, 0.1, 0.2, 0.2] }]), 10.2);
    t.add(frame(10.5, [{ class: 'cup', box: [0.5, 0.5, 0.6, 0.6] }]), 10.7);
    expect(t.boxesAt(10.25)[0].box).toEqual([0.1, 0.1, 0.2, 0.2]);
    expect(t.boxesAt(20)).toEqual([]);                          // the newest answer is 9.5 s late: too late
    expect(t.boxesAt(15)[0].box).toEqual([0.5, 0.5, 0.6, 0.6]); // 4.5 s late: the newest boxes, with the note
    expect(t.boxesAt(5)).toEqual([]);
  });

  it('moves a tracked box on along its path when the answer is late, so it walks with the person (ADM-843)', () => {
    const t = new BoxTimeline();
    t.add(frame(10, [{ class: 'person', track: 1, box: [0.1, 0.1, 0.2, 0.3] }, { class: 'cup', box: [0.5, 0.5, 0.6, 0.6] }]), 10.1);
    t.add(frame(11, [{ class: 'person', track: 1, box: [0.2, 0.1, 0.3, 0.3] }, { class: 'cup', box: [0.5, 0.5, 0.6, 0.6] }]), 11.1);
    const [person, cup] = t.boxesAt(13);                                  // 2 s after the newest answer
    expect(person.box.map(v => Math.round(v * 100) / 100)).toEqual([0.4, 0.1, 0.5, 0.3]);   // 0.1 a second to the right
    expect(cup.box).toEqual([0.5, 0.5, 0.6, 0.6]);                       // untracked: stays where it was
    expect(t.boxesAt(18)[0].box.map(v => Math.round(v * 100) / 100)).toEqual([0.5, 0.1, 0.6, 0.3]);   // 7 s late: moved 3 s at most
  });

  it('says how far behind the video the newest answer is', () => {
    const t = new BoxTimeline();
    t.add(frame(100, []), 100.1);
    expect(t.behind(0.2, 101.1)).toBeCloseTo(1.0, 5);        // the clock gap is -0.1 s (sent after now)
    expect(t.behind(5, 101.1)).toBe(0);
  });
});

describe('drawing helpers', () => {
  it('gives a label one colour and finds the picture inside a letterboxed video', () => {
    expect(colourOf('person')).toBe(colourOf('person'));
    expect(pictureRect(800, 600, 1600, 900)).toEqual({ x: 0, y: 75, w: 800, h: 450 });
  });
});

describe('openLiveResults', () => {
  it('sends the token first, passes frames on and closes', async () => {
    const sockets = [];
    class Socket {
      constructor(url) { this.url = url; this.sent = []; this.readyState = 1; sockets.push(this); }
      send(text) { this.sent.push(JSON.parse(text)); }
      close() { this.closed = true; }
    }
    const frames = []; const states = [];
    const close = openLiveResults(7, {
      onFrame: f => frames.push(f), onState: s => states.push(s), Socket,
      fetchToken: async () => ({ token: 'tok', socket: '/ws/training/stream/7a7a7a7a-0000-4000-8000-000000000007/', renew_after: 240 }),
    });
    await vi.waitFor(() => expect(sockets).toHaveLength(1));
    expect(sockets[0].url).toMatch(/\/ws\/training\/stream\/7a7a7a7a-0000-4000-8000-000000000007\/$/);
    sockets[0].onopen();
    expect(sockets[0].sent).toEqual([{ token: 'tok' }]);
    sockets[0].onmessage({ data: JSON.stringify({ type: 'ready' }) });
    sockets[0].onmessage({ data: JSON.stringify({ type: 'frame', frame: 1 }) });
    expect(states).toContain('live');
    expect(frames).toEqual([{ type: 'frame', frame: 1 }]);
    close();
    expect(sockets[0].closed).toBe(true);
  });

  it('never opens a socket address that is not the stream\'s own', async () => {
    const Socket = vi.fn();
    const states = [];
    openLiveResults(7, { onState: s => states.push(s), Socket,
      fetchToken: async () => ({ token: 'tok', socket: 'wss://evil.example/x' }) });
    await vi.waitFor(() => expect(states).toContain('refused'));
    expect(Socket).not.toHaveBeenCalled();
  });
});
