import { speechTiming } from './speechTiming';

// Alternating vowels and pauses, mono signed 16-bit PCM at 8 kHz.
function recording(parts: [number, number][], gain = 12000) {
  const samples = new Int16Array(parts.reduce((total, [ms]) => total + ms * 8, 0));
  let i = 0;
  for (const [ms, hz] of parts) {
    for (let n = 0; n < ms * 8; n++) samples[i++] = gain * Math.sin(n * Math.PI * hz / 4000);
  }
  return samples;
}

const model = recording([[300, 0], [600, 350], [400, 780], [1000, 0], [800, 460], [400, 910], [500, 0]]);
const voice = recording([[80, 0], [20, 650], [1100, 0], [400, 350], [480, 780], [300, 0], [700, 460], [540, 910], [380, 0]], 4000);

it('moves the picture to the original speech, preserving different pauses and ignoring an opening click', () => {
  const { points, idleMs } = speechTiming(model, voice);
  expect(points).toBeDefined();
  for (const [source, target] of [[300, 1200], [900, 1600], [1300, 2080], [2300, 2380], [3100, 3080], [3500, 3620]]) {
    const hi = points.findIndex(p => p.from >= source);
    const a = points[hi - 1], b = points[hi];
    const at = a.to + (b.to - a.to) * (source - a.from) / (b.from - a.from);
    expect(Math.abs(at - target)).toBeLessThan(90);
  }
  expect(points[0]).toEqual({ from: 0, to: 900 });
  expect(idleMs).toBeGreaterThanOrEqual(450);
  expect(idleMs).toBeLessThanOrEqual(500);
  expect(points.at(-1)).toEqual({ from: 4000, to: 4000 });
  expect(points.every((p, i) => !i || p.from > points[i - 1].from && p.to > points[i - 1].to)).toBe(true);
});

it('leaves aligned audio untouched and declines silence or unrelated sound', () => {
  expect(speechTiming(model, model)?.points).toEqual([]);
  expect(speechTiming(model, new Int16Array(model.length))).toBeUndefined();
  expect(speechTiming(recording([[4000, 2200]]), voice)).toBeUndefined();
});
