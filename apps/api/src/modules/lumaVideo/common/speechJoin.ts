// Measure the subject on small luma frames. Coordinates are in thumbnail
// pixels relative to the usual head position in a single-speaker shot.
export const thumbWidth = 256, thumbHeight = 144;
const cx = thumbWidth / 2, cy = 47;
type Transform = { scale: number; x: number; y: number };
const identity: Transform = { scale: 1, x: 0, y: 0 };

// A native-resolution patch near the face. Normalize the Laplacian by
// edge contrast so darker lighting alone does not trigger sharpening.
export function edgeDetail(patch: Buffer) {
  let high = 0, contrast = 0;
  for (let y = 1; y < thumbHeight - 1; y++) {
    for (let x = 1; x < thumbWidth - 1; x++) {
      const i = y * thumbWidth + x;
      const l = patch[i - 1], r = patch[i + 1], t = patch[i - thumbWidth], b = patch[i + thumbWidth];
      high += Math.abs(l + r + t + b - 4 * patch[i]);
      contrast += Math.abs(l - r) + Math.abs(t - b);
    }
  }
  return contrast ? high / contrast : 0;
}

export function fitFrames(tail: Buffer, head: Buffer): Transform | undefined {
  if (tail.length !== thumbWidth * thumbHeight || head.length !== tail.length) return;
  // Ignore the outer background and limit the influence of gestures.
  const { min, round, abs } = Math;
  function error({ scale, x, y }: Transform, stride: number) {
    let sum = 0, count = 0;
    for (let j = 6; j < 124; j += stride) {
      const row = round((j - cy) * scale + cy + y) * thumbWidth;
      if (row < 0 || row >= head.length) continue;
      for (let i = 65; i < 191; i += stride) {
        const col = round((i - cx) * scale + cx + x);
        sum += min(64, abs(tail[j * thumbWidth + i] - head[row + col]));
        count++;
      }
    }
    return sum / count;
  }
  const initial = error(identity, 1);
  if (initial < 2) return identity;
  let best = identity;
  for (const stride of [4, 1]) {
    const origin = best, radius = stride === 4 ? 7 : 4;
    let cost = error(origin, stride);
    for (let k = -radius; k <= radius; k++)
      for (let dx = -radius; dx <= radius; dx++)
        for (let dy = -radius; dy <= radius; dy++) {
          const candidate = {
            scale: origin.scale + k * stride / 100,
            x: origin.x + dx * stride / 2,
            y: origin.y + dy * stride / 2,
          };
          const score = error(candidate, stride);
          if (score < cost) {
            best = candidate;
            cost = score;
          }
        }
  }
  const residual = error(best, 1);
  if (residual > 12 || (initial > 9 && residual > initial * 0.8)) return;
  return residual < initial * 0.85 ? best : identity;
}

// Compose the pairwise transforms and intersect their visible rectangles.
// One fixed crop per take prevents a zoom or pan on every frame.
export function sharedCrops(joins: (Transform | undefined)[], width: number, height: number) {
  const transforms = [identity];
  for (const join of joins) {
    const prev = transforms.at(-1);
    transforms.push(join ? {
      scale: prev.scale * join.scale,
      x: prev.x * join.scale + join.x,
      y: prev.y * join.scale + join.y,
    } : identity);
  }
  let left = 0, top = 0, right = 1, bottom = 1;
  const boxes = transforms.map(({ scale, x, y }) => {
    const u = (x + cx * (1 - scale)) / thumbWidth;
    const v = (y + cy * (1 - scale)) / thumbHeight;
    left = Math.max(left, -u / scale);
    top = Math.max(top, -v / scale);
    right = Math.min(right, (1 - u) / scale);
    bottom = Math.min(bottom, (1 - v) / scale);
    return { u, v, scale };
  });
  const fraction = Math.min(right - left, bottom - top);
  // Do not cut away large parts of the speaker to compensate for a bad match.
  if (boxes.some(b => b.scale * fraction < 0.74)) return;
  const even = (n: number) => 2 * Math.round(n / 2);
  return boxes.map(({ u, v, scale }) => {
    const w = even(width * scale * fraction), h = even(height * scale * fraction);
    return {
      width: w, height: h,
      x: Math.max(0, Math.min(width - w, even(width * (u + (left + right - fraction) * scale / 2)))),
      y: Math.max(0, Math.min(height - h, even(height * (v + (top + bottom - fraction) * scale / 2)))),
    };
  });
}

// At most 8 frames from the quiet end of this take, never overlap two
// utterances or shorten the audio. The guide is 8 kHz mono.
export function transitionFrames(audio: Int16Array, fps: number) {
  const power: number[] = [];
  for (let i = audio.length; i >= 160; i -= 160) {
    let sum = 0;
    for (let j = i - 160; j < i; j++) sum += audio[j] ** 2;
    power.push(sum / 160);
  }
  const sorted = [...power].sort((a, b) => a - b);
  const speech = sorted[Math.floor(sorted.length * 0.9)];
  if (!speech || speech < 400) return 0;
  const quiet = power.findIndex(value => value > speech * 0.008);
  const frames = Math.floor((quiet * 0.02 - 0.04) * fps);
  return frames >= 3 ? Math.min(8, frames) : 0;
}
