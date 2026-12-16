// @vitest-environment jsdom
// Boxes on a video (src/live/liveBoxes.js, ADM-843 items 8-10, shared since ADM-1517): each frame's
// boxes are drawn at the moment the video shows it (the server clock against the video's own delay), moved along their
// tracks between answers; how far behind the answers are is said; the socket sends its token first and reconnects.
import { describe, expect, it, vi } from 'vitest';
import { BoxTimeline, STREAM_SOCKET, boxLabel, colourOf, drawBoxes, drawShapes, objectColour, openLiveSocket, pictureRect, pointsOf, skeletonOf } from './liveBoxes.js';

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

  it('in a video file, a tracked box slides and resizes between two answered frames, with its skeleton (owner 2026-12-16)', () => {
    const t = new BoxTimeline({ keepSeconds: Infinity });
    const points = (x) => [[x, 0.2, 0.9], [x + 0.1, 0.3, 0.8]];
    t.add({ type: 'frame', wall: 1, objects: [
      { class: 'car', track: 5, box: [0.1, 0.1, 0.2, 0.2], keypoints: points(0.1) },
      { class: 'car', track: 6, box: [0.6, 0.6, 0.7, 0.7] },             // gone in the next answer: stays where it was
      { class: 'cone', box: [0.8, 0.8, 0.9, 0.9] },                       // untracked: stays where it was
    ] });
    t.add({ type: 'frame', wall: 1.2, objects: [
      { class: 'car', track: 5, box: [0.3, 0.1, 0.5, 0.3], keypoints: points(0.3) },  // further right and bigger
      { class: 'bus', track: 9, box: [0, 0, 0.1, 0.1] },                  // new: appears when its frame is reached
    ] });
    const half = t.between(1.1);
    expect(half.map((o) => o.track ?? o.class)).toEqual([5, 6, 'cone']);
    half[0].box.forEach((v, i) => expect(v).toBeCloseTo([0.2, 0.1, 0.35, 0.25][i], 5));
    expect(half[0].keypoints[0][0]).toBeCloseTo(0.2, 5);
    expect(half[0].keypoints[0][2]).toBe(0.9);                            // a point's score is kept, not blended
    expect(half[1].box).toEqual([0.6, 0.6, 0.7, 0.7]);
    expect(half[2].box).toEqual([0.8, 0.8, 0.9, 0.9]);
    expect(t.between(1.2 + 0.01)).toBeNull();                             // after the last answer: the frame as answered
    expect(t.between(0.5)).toBeNull();                                    // before the first
    const far = new BoxTimeline({ keepSeconds: Infinity });
    far.add({ type: 'frame', wall: 0, objects: [] }); far.add({ type: 'frame', wall: 5, objects: [] });
    expect(far.between(2)).toBeNull();                                    // answers too far apart to blend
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

  it('gives each tracked person their own colour, kept from frame to frame, and an untracked object its class colour', () => {
    const people = [1, 2, 3, 4, 5, 6].map(track => objectColour({ class: 'person', track }));
    expect(new Set(people).size).toBe(6);                              // six people side by side: six colours
    expect(objectColour({ class: 'person', track: 3, box: [0, 0, 1, 1] })).toBe(people[2]);   // the same person later
    expect(objectColour({ class: 'person', track: 11 })).toBe(people[0]);                     // past ten they repeat
    expect(objectColour({ class: 'person' })).toBe(colourOf('person'));                       // no tracker: by class
  });
});

describe('openLiveSocket', () => {
  it('sends the token first, passes frames on and closes', async () => {
    const sockets = [];
    class Socket {
      constructor(url) { this.url = url; this.sent = []; this.readyState = 1; sockets.push(this); }
      send(text) { this.sent.push(JSON.parse(text)); }
      close() { this.closed = true; }
    }
    const frames = []; const states = [];
    const close = openLiveSocket({
      socketPattern: STREAM_SOCKET, onFrame: f => frames.push(f), onState: s => states.push(s), Socket,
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
    openLiveSocket({ socketPattern: STREAM_SOCKET, onState: s => states.push(s), Socket,
      fetchToken: async () => ({ token: 'tok', socket: 'wss://evil.example/x' }) });
    await vi.waitFor(() => expect(states).toContain('refused'));
    expect(Socket).not.toHaveBeenCalled();
  });
});

describe('a video file and the Run panel (ADM-1517)', () => {
  it('keeps every answer of a file, finds the frame shown and draws the chosen step', () => {
    const t = new BoxTimeline({ keepSeconds: Infinity });
    for (let i = 0; i < 40; i += 1) t.add({ type: 'frame', wall: i * 0.5, frame: i, objects: [{ class: 'a', box: [0, 0, 0.1, 0.1] }], steps: { s2: { objects: [{ class: 'b', box: [0.2, 0.2, 0.3, 0.3] }] } } });
    expect(t.frames).toHaveLength(40);                                // nothing dropped after 15 s
    expect(t.frameAt(3.2).frame).toBe(6);
    expect(t.frameAt(3.0).frame).toBe(6);
    t.setObjectsOf(f => f.steps.s2.objects);
    expect(t.boxesAt(3)[0].class).toBe('b');
  });

  it('replaces an answer of the same moment instead of keeping two', () => {
    const t = new BoxTimeline();
    t.add({ type: 'frame', wall: 1, objects: [] });
    t.add({ type: 'frame', wall: 1, objects: [{ class: 'x', box: [0, 0, 1, 1] }] });
    expect(t.frames).toHaveLength(1);
    expect(t.boxesAt(1)).toHaveLength(1);
  });

  it('labels a box with its class, track id and score', () => {
    expect(boxLabel({ class: 'player', track: 3, score: 0.914 })).toBe('player #3 91%');
    expect(boxLabel({ label: 'ball' })).toBe('ball');
  });

  it('reads body points as lists or objects, and draws the COCO skeleton only with sure ends', () => {
    expect(pointsOf({ keypoints: [[0.1, 0.2], { x: 0.3, y: 0.4, score: 0.2 }, 'x'] })).toEqual([[0.1, 0.2, 1], [0.3, 0.4, 0.2], null]);
    const pts = Array.from({ length: 17 }, (_v, i) => [i / 20, i / 20, 0.9]);
    expect(skeletonOf({ keypoints: pts })).toHaveLength(19);
    pts[0][2] = 0.1;                                                  // the nose is a guess: its two lines go
    expect(skeletonOf({ keypoints: pts })).toHaveLength(17);
    expect(skeletonOf({ keypoints: pts.slice(0, 5) })).toEqual([]);
  });

  it('draws boxes, labels and points on the canvas', () => {
    const calls = [];
    const context = new Proxy({ canvas: { width: 100, height: 100 }, measureText: () => ({ width: 30 }) }, {
      get(target, key) { if (key in target) return target[key]; return (...args) => calls.push([key, ...args]); },
      set(target, key, value) { target[key] = value; return true; },
    });
    drawBoxes(context, [{ class: 'p', track: 1, box: [0.1, 0.1, 0.5, 0.5], keypoints: Array.from({ length: 17 }, () => [0.2, 0.2, 1]) }], { x: 0, y: 0, w: 100, h: 100 });
    expect(calls.some(c => c[0] === 'strokeRect' && c[1] === 10 && c[3] === 40)).toBe(true);
    expect(calls.filter(c => c[0] === 'arc')).toHaveLength(17);
    expect(calls.some(c => c[0] === 'fillText' && c[1] === 'p #1')).toBe(true);
  });

  it('writes the workflow\'s own label, draws a box alone for an empty one, and the zones and lines under the boxes', () => {
    expect(boxLabel({ class: 'car', track: 90, score: 0.92, drawn_label: 'car 32 km/h' })).toBe('car 32 km/h');
    expect(boxLabel({ class: 'car', track: 90, score: 0.92 })).toBe('car #90 92%');
    const calls = [];
    const context = new Proxy({ canvas: { width: 100, height: 100 }, measureText: () => ({ width: 30 }) }, {
      get(target, key) { if (key in target) return target[key]; return (...args) => calls.push([key, ...args]); },
      set(target, key, value) { target[key] = value; return true; },
    });
    const shapes = [
      { kind: 'zone', points: [[0, 0.5], [1, 0.5], [1, 1], [0, 1]], colour: '#2563eb', text: 'Lane 1: 3' },
      { kind: 'line', points: [[0, 0.2], [1, 0.2]], colour: '#dc2626', text: 'Cars: in 0 / out 5' },
    ];
    drawBoxes(context, [{ class: 'car', box: [0.1, 0.1, 0.5, 0.5], drawn_label: '' }], { x: 0, y: 0, w: 100, h: 100 }, 1, shapes);
    const texts = calls.filter(c => c[0] === 'fillText').map(c => c[1]);
    expect(texts).toEqual(['Lane 1: 3', 'Cars: in 0 / out 5']);        // no label on the box: its text is empty
    expect(calls.filter(c => c[0] === 'fill').length).toBe(2);           // the zone's fill and the line's arrow tip
    const firstShape = calls.findIndex(c => c[0] === 'stroke'); const box = calls.findIndex(c => c[0] === 'strokeRect');
    expect(firstShape).toBeGreaterThan(-1); expect(box).toBeGreaterThan(firstShape);   // the shapes under the box
    // The line's arrow points to its "in" side: the right-hand side walking from A to B, y downwards (below the line).
    const arrow = calls.filter(c => c[0] === 'lineTo').find(c => c[1] === 50);
    expect(arrow[2]).toBeGreaterThan(20);
  });

  it('stacks the labels of shapes drawn in one place so every count can be read (live 2026-12-16: five counters, one line)', () => {
    const calls = [];
    const context = new Proxy({ canvas: { width: 100, height: 100 }, measureText: () => ({ width: 30 }) }, {
      get(target, key) { if (key in target) return target[key]; return (...args) => calls.push([key, ...args]); },
      set(target, key, value) { target[key] = value; return true; },
    });
    const line = (text) => ({ kind: 'line', points: [[0.1, 0.5], [0.9, 0.5]], colour: '#2563eb', text });
    drawShapes(context, [line('Cars: in 0 / out 166'), line('Motorcycles: in 2 / out 90'), line('Trucks: in 0 / out 11')], { x: 0, y: 0, w: 100, h: 100 });
    const tops = calls.filter(c => c[0] === 'fillRect').map(c => c[2]);
    expect(tops).toEqual([32, 12, 50]);                 // above the line, above that, then just below it (no room on top)
  });
});
