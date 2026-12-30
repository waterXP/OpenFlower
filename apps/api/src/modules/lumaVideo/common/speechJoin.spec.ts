import { edgeDetail, fitFrames, sharedCrops, transitionFrames } from './speechJoin';

function portrait(scale = 1, dx = 0, dy = 0) {
  return Buffer.from(Array.from({ length: 256 * 144 }, (_, i) => {
    const x = (i % 256 - 128 - dx) / scale, y = (Math.floor(i / 256) - 47 - dy) / scale;
    return x * x + (y + 10) ** 2 < 22 ** 2 || (Math.abs(x) < 38 && y > 15) ? 40 : 190;
  }));
}

it('registers the previous tail with the next head and crops both to one common field of view', () => {
  const shift = fitFrames(portrait(), portrait(1.2, 3, 8));
  expect(shift.scale).toBeCloseTo(1.2, 1);
  const [a, b] = sharedCrops([shift], 1280, 720);
  expect(b.width / a.width).toBeCloseTo(1.2, 1);
  for (const box of [a, b]) {
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(1280);
    expect(box.y + box.height).toBeLessThanOrEqual(720);
    expect(box.width / box.height).toBeCloseTo(16 / 9, 2);
  }
});

it('keeps undisturbed shots and does not try to morph unrelated scenes', () => {
  expect(fitFrames(portrait(), Buffer.alloc(256 * 144, 0))).toBeUndefined();
  expect(fitFrames(portrait(), portrait())).toMatchObject({ scale: 1, x: 0, y: 0 });
  expect(sharedCrops([undefined], 1280, 720)).toEqual(Array(2).fill({ width: 1280, height: 720, x: 0, y: 0 }));
});

it('measures softer edges without treating lower contrast as defocus', () => {
  const edge = (rise: number, contrast: number) => Buffer.from(Array.from({ length: 256 * 144 },
    (_, i) => Math.max(0, Math.min(contrast, (i % 256 - 100) * contrast / rise))))
  expect(edgeDetail(edge(6, 120))).toBeLessThan(edgeDetail(edge(1, 120)))
  expect(edgeDetail(edge(1, 60))).toBeCloseTo(edgeDetail(edge(1, 120)))
  expect(edgeDetail(Buffer.alloc(256 * 144))).toBe(0)
})

it('borrows only silent frames from the outgoing recording, leaving spoken words alone', () => {
  const audio = new Int16Array(24000).fill(6000);
  expect(transitionFrames(audio, 30)).toBe(0);
  audio.fill(0, 22400);
  expect(transitionFrames(audio, 30)).toBeGreaterThanOrEqual(3);
  expect(transitionFrames(audio, 30)).toBeLessThanOrEqual(6);
  expect(transitionFrames(new Int16Array(24000), 30)).toBe(0);
});
