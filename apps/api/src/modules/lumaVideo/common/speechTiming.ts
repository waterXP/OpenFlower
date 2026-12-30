// Mono 8 kHz PCM. A point maps a time in the model's video to the same sound
// in the original recording (milliseconds). Only the picture is retimed.
type Point = { from: number; to: number };
const hopMs = 20;
const hop = hopMs * 8;
const bands = 20;
const window = Float64Array.from({ length: 256 }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / 255));
const bins = Array.from({ length: 63 }, (_, i) => {
  const hz = (i + 1) * 62.5;
  const band = Math.log1p(hz / 700) / Math.log1p(4000 / 700) * (bands - 1);
  return { coefficient: 2 * Math.cos(2 * Math.PI * hz / 8000), lo: Math.floor(band), weight: band % 1 };
});

function features(samples: Int16Array) {
  const frame = new Float64Array(window.length);
  const frames = Array.from({ length: Math.floor(samples.length / hop) }, (_, i) => {
    let power = 0;
    for (let n = 0; n < frame.length; n++) {
      const k = i * hop + n - 48;
      const x = samples[k] || 0;
      power += (window[n] * x) ** 2;
      frame[n] = window[n] * (x - 0.97 * (samples[k - 1] || 0));
    }
    // Goertzel power in overlapping mel bands. Normalise each log spectrum
    // so different recording levels don't change the vowel matches.
    const spectrum = new Float32Array(bands);
    for (const { coefficient, lo, weight } of bins) {
      let a = 0, b = 0;
      for (let n = 0; n < frame.length; n++) {
        const next = frame[n] + coefficient * a - b;
        b = a;
        a = next;
      }
      const value = a * a + b * b - coefficient * a * b;
      spectrum[lo] += (1 - weight) * value;
      spectrum[lo + 1] += weight * value;
    }
    let mean = 0;
    for (let n = 0; n < bands; n++) mean += spectrum[n] = Math.log(1 + spectrum[n] + power * 0.0001);
    let norm = 0;
    for (let n = 0; n < bands; n++) norm += (spectrum[n] -= mean / bands) ** 2;
    for (let n = 0; n < bands; n++) spectrum[n] /= Math.sqrt(norm || 1);
    return { db: 10 * Math.log10(1 + power / 96), spectrum, active: 0 };
  });
  const levels = frames.map(f => f.db).sort((a, b) => a - b);
  const peak = levels[Math.floor(levels.length * 0.9)];
  if (!peak || peak < 25) return;
  for (const f of frames) f.active = Math.min(1, Math.max(0, (f.db - peak + 30) / 14));
  // Ignore isolated clicks and the noise floor at either end.
  const voiced = frames.map((_, i) => [0, 1, 2, 3].every(k => frames[i + k]?.active > 0.45));
  const first = voiced.indexOf(true), last = voiced.lastIndexOf(true) + 3;
  if (first < 0 || last - first < 12) return;
  const idleMs = (frames.length - 1 - frames.findLastIndex(f => f.active > 0.3)) * hopMs;
  return { first, idleMs, frames: frames.slice(first, last + 1) };
}

type Frame = NonNullable<ReturnType<typeof features>>['frames'][number];
function distance(a: Frame, b: Frame) {
  let cosine = 0;
  for (let i = 0; i < bands; i++) cosine += a.spectrum[i] * b.spectrum[i];
  return (1 - cosine) * Math.min(a.active, b.active) + Math.abs(a.active - b.active) * 0.9;
}

// Dynamic time warping within a single clip. Quiet gaps may stretch more
// freely than spoken syllables. Retain only two cost rows and the backtrace.
function align(a: Frame[], b: Frame[]) {
  const path = new Uint8Array(a.length * b.length);
  let prev = new Float64Array(b.length + 1).fill(Infinity);
  let row = new Float64Array(prev.length);
  prev[0] = 0;
  for (let i = 1; i <= a.length; i++) {
    row.fill(Infinity);
    const center = Math.round(i * b.length / a.length);
    for (let j = Math.max(1, center - 125); j <= Math.min(b.length, center + 125); j++) {
      const x = a[i - 1], y = b[j - 1];
      const penalty = 0.04 + 0.13 * Math.max(x.active, y.active);
      const best = Math.min(prev[j - 1], prev[j] + penalty, row[j - 1] + penalty);
      row[j] = best + distance(x, y) + Math.abs(center - j) * 0.001;
      path[(i - 1) * b.length + j - 1] = best === prev[j - 1] ? 0 : best === prev[j] + penalty ? 1 : 2;
    }
    [prev, row] = [row, prev];
  }
  let score = 0, weight = 0;
  const times = new Float64Array(a.length);
  for (let i = a.length - 1, j = b.length - 1; i >= 0 && j >= 0;) {
    const direction = path[i * b.length + j];
    score += distance(a[i], b[j]);
    weight += Math.max(a[i].active, b[j].active);
    times[i] = j;
    if (direction !== 2) i--;
    if (direction !== 1) j--;
  }
  if (weight && score / weight < 0.34) return times;
}

// Keep the FFmpeg expression small while staying within half an output frame.
function simplify(points: Point[]): Point[] {
  const first = points[0], last = points.at(-1);
  const slope = (last.to - first.to) / (last.from - first.from);
  let max = 15, split = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const error = Math.abs(first.to + (points[i].from - first.from) * slope - points[i].to);
    if (error > max) {
      max = error;
      split = i;
    }
  }
  if (!split) return [first, last];
  return [...simplify(points.slice(0, split + 1)).slice(0, -1), ...simplify(points.slice(split))];
}

// An empty curve indicates a verified match with no adjustment needed.
// Undefined means there was insufficient evidence to change the video.
export function speechTiming(model: Int16Array, original: Int16Array): { points: Point[]; idleMs: number } | undefined {
  const a = features(model), b = features(original);
  if (!a || !b) return;
  const times = align(a.frames, b.frames);
  if (!times) return;
  const end = { from: model.length / 8, to: original.length / 8 };
  // Keep the lead-in explicit so a long pause can use idle movement without
  // slowing down the speaker's first breath or changing the original audio.
  const lead = (b.first - a.first) * hopMs;
  const points: Point[] = [{ from: 0, to: lead > 80 ? lead : 0 }];
  // Smooth the path over adjacent phonemes to avoid jerky frame holds.
  for (let i = 0; i < times.length; i += 5) {
    // Interpolate through pauses rather than matching background noise.
    if (!a.frames.slice(Math.max(0, i - 4), i + 5).some(f => f.active > 0.3)) continue;
    let offset = 0, weight = 0;
    for (let j = Math.max(0, i - 6); j <= Math.min(times.length - 1, i + 6); j++) {
      offset += (times[j] - j) * (7 - Math.abs(j - i));
      weight += 7 - Math.abs(j - i);
    }
    const from = (a.first + i + 0.5) * hopMs;
    const to = Math.round((b.first + i + 0.5 + offset / weight) * hopMs);
    if (to > points.at(-1).to && to < end.to) points.push({ from, to });
  }
  points.push(end);
  const changed = points.some(p => Math.abs(p.to - p.from) > 40);
  return { points: changed ? simplify(points) : [], idleMs: a.idleMs };
}

// Each hinge changes the slope from this point onwards. Use microseconds before
// resampling to avoid quantising the timestamps to the input frame rate.
export function timingFilter(points: Point[], openingMs = 0) {
  let slope = 0;
  const terms = points.slice(1).map((point, i) => {
    const prev = points[i];
    const next = (point.to - prev.to) / (point.from - prev.from);
    const change = next - slope;
    slope = next;
    return `(${change.toFixed(8)})*max(0,T-${prev.from / 1000})`;
  });
  const offset = (points[0].to - openingMs) / 1000;
  return `settb=AVTB,setpts='(${offset}+${terms.join('+')})/TB'`;
}
