// DOM-free pixel processing shared by the OffscreenCanvas worker and the
// main-thread fallback. Keeping one implementation guarantees that grading and
// filters look identical on both paths, and lets the rules be unit-tested.

import type { Rect } from "./image-core";

export interface PixelImage {
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}

export type FilterName = "grayscale" | "sepia" | "invert" | "blur" | "sharpen" | "warm" | "cool" | "vintage" | "noir";

export interface Grading {
  brightness: number;
  contrast: number;
  saturation: number;
  exposure: number;
  temperature: number;
  tint: number;
  highlights: number;
  shadows: number;
  vibrance: number;
  hue: number;
  gamma: number;
}

export const NEUTRAL_GRADING: Grading = {
  brightness: 0, contrast: 0, saturation: 0, exposure: 0,
  temperature: 0, tint: 0, highlights: 0, shadows: 0,
  vibrance: 0, hue: 0, gamma: 0,
};

export const GRADING_KEYS = Object.keys(NEUTRAL_GRADING) as Array<keyof Grading>;
export const BLUR_CSS = "blur(1.5px)";

const clamp = (value: number, low: number, high: number) => (value < low ? low : value > high ? high : value);
const finite = (value: number, fallback: number) => (Number.isFinite(value) ? value : fallback);

export function normalizeGrading(value: Partial<Grading> | null | undefined): Grading {
  const source = value ?? {};
  const result = { ...NEUTRAL_GRADING };
  for (const key of GRADING_KEYS) {
    const limit = key === "hue" ? 180 : 100;
    result[key] = clamp(finite(source[key] ?? 0, 0), -limit, limit);
  }
  return result;
}

export function isNeutralGrading(value: Partial<Grading> | null | undefined): boolean {
  const grading = normalizeGrading(value);
  return GRADING_KEYS.every((key) => grading[key] === 0);
}

/** Photographic exposure: -100 → 0.25× (-2 EV), +100 → 4× (+2 EV). */
export function exposureMultiplier(value: number): number {
  return Math.pow(2, clamp(finite(value, 0), -100, 100) / 50);
}

function luma(r: number, g: number, b: number): number {
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}

export function applyGrading(image: PixelImage, value: Partial<Grading> | null | undefined): PixelImage {
  const grading = normalizeGrading(value);
  const width = Math.max(0, Math.floor(image.width));
  const height = Math.max(0, Math.floor(image.height));
  const output = new Uint8ClampedArray(image.data.length);
  const gammaPow = 1 / Math.pow(2, grading.gamma / 100);
  const gammaLut = new Float32Array(256);
  for (let index = 0; index < 256; index++) gammaLut[index] = 255 * Math.pow(index / 255, gammaPow);
  const light = exposureMultiplier(grading.exposure);
  const bright = grading.brightness * 2.55;
  const contrast = 1 + grading.contrast / 100;
  const temp = grading.temperature / 100;
  const tint = grading.tint / 100;
  const redGain = Math.max(0, 1 + temp * 0.25 + tint * 0.08);
  const greenGain = Math.max(0, 1 + temp * 0.04 - tint * 0.2);
  const blueGain = Math.max(0, 1 - temp * 0.25 + tint * 0.08);
  const highlightAmount = grading.highlights * 1.2;
  const shadowAmount = grading.shadows * 1.2;
  const satAmount = grading.saturation / 100;
  const vibAmount = (grading.vibrance / 100) * 0.8;
  const hueRadians = (grading.hue * Math.PI) / 180;
  const rotate = grading.hue !== 0;
  const cos = Math.cos(hueRadians);
  const sin = Math.sin(hueRadians);
  const hueMatrix = [
    0.213 + cos * 0.787 - sin * 0.213, 0.715 - cos * 0.715 - sin * 0.715, 0.072 - cos * 0.072 + sin * 0.928,
    0.213 - cos * 0.213 + sin * 0.143, 0.715 + cos * 0.285 + sin * 0.140, 0.072 - cos * 0.072 - sin * 0.283,
    0.213 - cos * 0.213 - sin * 0.787, 0.715 - cos * 0.715 + sin * 0.715, 0.072 + cos * 0.928 + sin * 0.072,
  ];
  const source = image.data;

  for (let index = 0; index < width * height; index++) {
    const offset = index * 4;
    let r = gammaLut[source[offset]] * light + bright;
    let g = gammaLut[source[offset + 1]] * light + bright;
    let b = gammaLut[source[offset + 2]] * light + bright;
    r = (r - 127.5) * contrast + 127.5;
    g = (g - 127.5) * contrast + 127.5;
    b = (b - 127.5) * contrast + 127.5;
    r *= redGain;
    g *= greenGain;
    b *= blueGain;

    const luminance = luma(r, g, b) / 255;
    const shadowWeight = (1 - luminance) * (1 - luminance);
    const highlightWeight = luminance * luminance;
    const tone = shadowAmount * shadowWeight + highlightAmount * highlightWeight;
    r += tone;
    g += tone;
    b += tone;

    const grey = luma(r, g, b);
    const max = Math.max(r, g, b);
    const currentSaturation = max > 0 ? (max - Math.min(r, g, b)) / max : 0;
    const saturation = clamp(1 + satAmount + vibAmount * (1 - currentSaturation), 0, 2.5);
    r = grey + (r - grey) * saturation;
    g = grey + (g - grey) * saturation;
    b = grey + (b - grey) * saturation;

    if (rotate) {
      const hr = hueMatrix[0] * r + hueMatrix[1] * g + hueMatrix[2] * b;
      const hg = hueMatrix[3] * r + hueMatrix[4] * g + hueMatrix[5] * b;
      const hb = hueMatrix[6] * r + hueMatrix[7] * g + hueMatrix[8] * b;
      r = hr;
      g = hg;
      b = hb;
    }

    output[offset] = clamp(r, 0, 255);
    output[offset + 1] = clamp(g, 0, 255);
    output[offset + 2] = clamp(b, 0, 255);
    output[offset + 3] = source[offset + 3];
  }
  return { width, height, data: output };
}

/** Small deterministic blur used when a browser has no ctx.filter support. */
export function boxBlurPixels(image: PixelImage): PixelImage {
  const width = Math.max(0, Math.floor(image.width));
  const height = Math.max(0, Math.floor(image.height));
  const source = image.data;
  const output = new Uint8ClampedArray(source.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let count = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = Math.max(0, Math.min(height - 1, y + dy));
        for (let dx = -1; dx <= 1; dx++) {
          const xx = Math.max(0, Math.min(width - 1, x + dx));
          const offset = (yy * width + xx) * 4;
          r += source[offset];
          g += source[offset + 1];
          b += source[offset + 2];
          count += 1;
        }
      }
      const offset = (y * width + x) * 4;
      output[offset] = r / count;
      output[offset + 1] = g / count;
      output[offset + 2] = b / count;
      output[offset + 3] = source[offset + 3];
    }
  }
  return { width, height, data: output };
}

export function sharpenPixels(image: PixelImage): PixelImage {
  const width = Math.max(0, Math.floor(image.width));
  const height = Math.max(0, Math.floor(image.height));
  const output = new Uint8ClampedArray(image.data);
  if (width < 3 || height < 3) return { width, height, data: output };
  const source = image.data;
  const kernel = [0, -1, 0, -1, 5, -1, 0, -1, 0];
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      for (let channel = 0; channel < 3; channel++) {
        let sum = 0;
        for (let ky = -1; ky <= 1; ky++) {
          for (let kx = -1; kx <= 1; kx++) {
            sum += source[((y + ky) * width + x + kx) * 4 + channel] * kernel[(ky + 1) * 3 + kx + 1];
          }
        }
        output[(y * width + x) * 4 + channel] = sum;
      }
    }
  }
  return { width, height, data: output };
}

const SEPIA: ReadonlyArray<number> = [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131];

export function applyFilter(image: PixelImage, filter: FilterName): PixelImage {
  if (filter === "sharpen") return sharpenPixels(image);
  const width = Math.max(0, Math.floor(image.width));
  const height = Math.max(0, Math.floor(image.height));
  const output = new Uint8ClampedArray(image.data.length);
  const source = image.data;
  const grade = (r: number, g: number, b: number): [number, number, number] => {
    switch (filter) {
      case "grayscale": {
        const value = luma(r, g, b);
        return [value, value, value];
      }
      case "sepia":
        return [
          SEPIA[0] * r + SEPIA[1] * g + SEPIA[2] * b,
          SEPIA[3] * r + SEPIA[4] * g + SEPIA[5] * b,
          SEPIA[6] * r + SEPIA[7] * g + SEPIA[8] * b,
        ];
      case "invert":
        return [255 - r, 255 - g, 255 - b];
      case "warm":
        return [Math.min(255, r * 1.12 + 8), g, Math.max(0, b * 0.86 - 4)];
      case "cool":
        return [Math.max(0, r * 0.88 - 4), g, Math.min(255, b * 1.14 + 8)];
      case "vintage":
        return [
          Math.min(255, r * 0.95 + g * 0.12 + b * 0.05 + 12),
          Math.min(255, g * 0.92 + b * 0.08 + 6),
          Math.min(255, b * 0.72 + 14),
        ];
      case "noir": {
        const value = Math.pow(luma(r, g, b) / 255, 0.85) * 255;
        return [value, value, value];
      }
      default:
        return [r, g, b];
    }
  };
  for (let index = 0; index < width * height; index++) {
    const offset = index * 4;
    const [r, g, b] = grade(source[offset], source[offset + 1], source[offset + 2]);
    output[offset] = clamp(r, 0, 255);
    output[offset + 1] = clamp(g, 0, 255);
    output[offset + 2] = clamp(b, 0, 255);
    output[offset + 3] = source[offset + 3];
  }
  return { width, height, data: output };
}

const hexPart = (value: number) => clamp(Math.round(finite(value, 0)), 0, 255).toString(16).padStart(2, "0");

export function pixelHex(r: number, g: number, b: number): string {
  return `#${hexPart(r)}${hexPart(g)}${hexPart(b)}`;
}

/** Median-cut style bucket sampling: bounded work, no dependency on the DOM. */
export function extractPalette(image: PixelImage, count = 6): string[] {
  const wanted = Math.max(1, Math.min(12, Math.floor(finite(count, 6))));
  const width = Math.max(0, Math.floor(image.width));
  const height = Math.max(0, Math.floor(image.height));
  const total = width * height;
  if (!total) return [];
  const step = Math.max(1, Math.floor(total / 120_000));
  const buckets = new Map<number, { count: number; r: number; g: number; b: number }>();
  for (let index = 0; index < total; index += step) {
    const offset = index * 4;
    if (image.data[offset + 3] < 8) continue;
    const r = image.data[offset];
    const g = image.data[offset + 1];
    const b = image.data[offset + 2];
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.count += 1;
      bucket.r += r;
      bucket.g += g;
      bucket.b += b;
    } else {
      buckets.set(key, { count: 1, r, g, b });
    }
  }
  const ranked = [...buckets.values()].sort((a, b) => b.count - a.count);
  const colors: Array<[number, number, number]> = [];
  for (const bucket of ranked) {
    const rgb: [number, number, number] = [bucket.r / bucket.count, bucket.g / bucket.count, bucket.b / bucket.count];
    const tooClose = colors.some(([r, g, b]) =>
      Math.abs(r - rgb[0]) + Math.abs(g - rgb[1]) + Math.abs(b - rgb[2]) < 60);
    if (!tooClose) colors.push(rgb);
    if (colors.length >= wanted) break;
  }
  return colors.map(([r, g, b]) => pixelHex(r, g, b));
}

function copyPixels(image: PixelImage): PixelImage {
  return { width: image.width, height: image.height, data: new Uint8ClampedArray(image.data) };
}

function cropPixels(image: PixelImage, rect: Rect): PixelImage {
  const data = new Uint8ClampedArray(rect.width * rect.height * 4);
  for (let y = 0; y < rect.height; y++) {
    const from = ((rect.y + y) * image.width + rect.x) * 4;
    data.set(image.data.subarray(from, from + rect.width * 4), y * rect.width * 4);
  }
  return { width: rect.width, height: rect.height, data };
}

function padPixels(image: PixelImage, padding: number): PixelImage {
  const pad = Math.max(0, Math.floor(finite(padding, 0)));
  if (!pad) return copyPixels(image);
  const width = image.width + pad * 2;
  const height = image.height + pad * 2;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < image.height; y++) {
    const from = y * image.width * 4;
    const to = ((y + pad) * width + pad) * 4;
    data.set(image.data.subarray(from, from + image.width * 4), to);
  }
  return { width, height, data };
}

/** Smallest rectangle containing pixels above the alpha threshold. */
export function trimBounds(image: PixelImage, threshold = 4): Rect | null {
  const width = Math.max(0, Math.floor(image.width));
  const height = Math.max(0, Math.floor(image.height));
  const limit = clamp(Math.floor(finite(threshold, 4)), 0, 255);
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (image.data[(y * width + x) * 4 + 3] <= limit) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

export function trimPixels(image: PixelImage, threshold = 4): PixelImage {
  const bounds = trimBounds(image, threshold);
  return bounds ? cropPixels(image, bounds) : copyPixels(image);
}

/** Applies one shared crop rectangle and optional transparent padding. */
export function cropWithPaddingPixels(image: PixelImage, rect: Rect, padding = 0): PixelImage {
  const width = Math.max(0, Math.floor(finite(rect.width, 0)));
  const height = Math.max(0, Math.floor(finite(rect.height, 0)));
  if (!width || !height) return copyPixels(image);
  const x = clamp(Math.floor(finite(rect.x, 0)), 0, Math.max(0, image.width - width));
  const y = clamp(Math.floor(finite(rect.y, 0)), 0, Math.max(0, image.height - height));
  const bounds: Rect = { x, y, width: Math.min(width, image.width), height: Math.min(height, image.height) };
  if (!bounds.width || !bounds.height) return copyPixels(image);
  return padPixels(cropPixels(image, bounds), padding);
}

function colorDistance(data: Uint8ClampedArray, offset: number, r: number, g: number, b: number): number {
  return Math.abs(data[offset] - r) + Math.abs(data[offset + 1] - g) + Math.abs(data[offset + 2] - b);
}

/** Removes only background that touches the image border, preserving interior holes. */
export function removeBackgroundPixels(image: PixelImage, tolerance = 18): PixelImage {
  const width = Math.max(0, Math.floor(image.width));
  const height = Math.max(0, Math.floor(image.height));
  const output = copyPixels(image);
  const total = width * height;
  if (!total) return output;
  const limit = clamp(finite(tolerance, 18), 0, 80) * 6;
  const softLimit = limit * 1.5;
  const patch = (cx: number, cy: number): [number, number, number] | null => {
    let r = 0;
    let g = 0;
    let b = 0;
    let count = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || x >= width || y < 0 || y >= height) continue;
        const offset = (y * width + x) * 4;
        if (image.data[offset + 3] < 128) continue;
        r += image.data[offset];
        g += image.data[offset + 1];
        b += image.data[offset + 2];
        count += 1;
      }
    }
    return count ? [r / count, g / count, b / count] : null;
  };
  const corners = [patch(1, 1), patch(width - 2, 1), patch(1, height - 2), patch(width - 2, height - 2)]
    .filter((value): value is [number, number, number] => value !== null);
  if (!corners.length) return output;
  const background: [number, number, number] = [
    corners.reduce((sum, value) => sum + value[0], 0) / corners.length,
    corners.reduce((sum, value) => sum + value[1], 0) / corners.length,
    corners.reduce((sum, value) => sum + value[2], 0) / corners.length,
  ];
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  const enqueue = (index: number) => {
    if (visited[index]) return;
    const distance = colorDistance(image.data, index * 4, background[0], background[1], background[2]);
    if (distance > softLimit || image.data[index * 4 + 3] < 8) return;
    visited[index] = 1;
    queue[tail++] = index;
  };
  for (let x = 0; x < width; x++) {
    enqueue(x);
    enqueue((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    enqueue(y * width);
    enqueue(y * width + width - 1);
  }
  while (head < tail) {
    const index = queue[head++];
    const offset = index * 4;
    const distance = colorDistance(image.data, offset, ...background);
    if (distance <= limit) output.data[offset + 3] = 0;
    else if (distance < softLimit) {
      output.data[offset + 3] = clamp(255 * ((softLimit - distance) / (softLimit - limit)), 0, 255);
    }
    const x = index % width;
    const y = Math.floor(index / width);
    if (x > 0) enqueue(index - 1);
    if (x < width - 1) enqueue(index + 1);
    if (y > 0) enqueue(index - width);
    if (y < height - 1) enqueue(index + width);
  }
  return output;
}

/** Border cleanup plus transparent-edge trim and safe padding for logos/CSS assets. */
export function cleanupLogoPixels(image: PixelImage, tolerance = 18, padding = 12): PixelImage {
  const cleaned = removeBackgroundPixels(image, tolerance);
  const bounds = trimBounds(cleaned, 4);
  if (!bounds) return cleaned;
  return padPixels(cropPixels(cleaned, bounds), padding);
}

/** Edge-aware 3×3 smoothing; strong edges survive while flat noise is reduced. */
export function denoisePixels(image: PixelImage, strength = 20): PixelImage {
  const amount = clamp(finite(strength, 20), 0, 100) / 100;
  const width = Math.max(0, Math.floor(image.width));
  const height = Math.max(0, Math.floor(image.height));
  const source = image.data;
  const output = copyPixels(image);
  if (!amount || width < 3 || height < 3) return output;
  const tolerance = 8 + amount * 80;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      if (source[offset + 3] < 8) continue;
      let r = source[offset] * 2;
      let g = source[offset + 1] * 2;
      let b = source[offset + 2] * 2;
      let weight = 2;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          const neighbor = (ny * width + nx) * 4;
          if (source[neighbor + 3] < 8) continue;
          const distance = colorDistance(source, offset, source[neighbor], source[neighbor + 1], source[neighbor + 2]);
          if (distance > tolerance) continue;
          const factor = 1 - distance / (tolerance + 1);
          r += source[neighbor] * factor;
          g += source[neighbor + 1] * factor;
          b += source[neighbor + 2] * factor;
          weight += factor;
        }
      }
      output.data[offset] = source[offset] * (1 - amount) + (r / weight) * amount;
      output.data[offset + 1] = source[offset + 1] * (1 - amount) + (g / weight) * amount;
      output.data[offset + 2] = source[offset + 2] * (1 - amount) + (b / weight) * amount;
    }
  }
  return output;
}

/** Unsharp mask driven by the same bounded blur used by the filter fallback. */
export function unsharpPixels(image: PixelImage, amount = 30): PixelImage {
  const strength = clamp(finite(amount, 30), 0, 100) / 100;
  const output = copyPixels(image);
  if (!strength) return output;
  const blurred = boxBlurPixels(image);
  for (let index = 0; index < output.width * output.height; index++) {
    const offset = index * 4;
    for (let channel = 0; channel < 3; channel++) {
      output.data[offset + channel] = image.data[offset + channel]
        + (image.data[offset + channel] - blurred.data[offset + channel]) * strength;
    }
  }
  return output;
}

export function photoCleanupPixels(image: PixelImage, denoise = 20, sharpen = 30): PixelImage {
  const smoothed = denoise > 0 ? denoisePixels(image, denoise) : copyPixels(image);
  return sharpen > 0 ? unsharpPixels(smoothed, sharpen) : smoothed;
}

function lanczosWeight(distance: number): number {
  const value = Math.abs(distance);
  if (value < 1e-6) return 1;
  if (value >= 3) return 0;
  const pi = Math.PI * value;
  return (Math.sin(pi) / pi) * (Math.sin(pi / 3) / (pi / 3));
}

/** Separate Lanczos3 passes with premultiplied alpha for clean logo/photo upscales. */
export function lanczosResize(image: PixelImage, width: number, height: number): PixelImage {
  const targetWidth = Math.max(1, Math.floor(finite(width, image.width)));
  const targetHeight = Math.max(1, Math.floor(finite(height, image.height)));
  const sourceWidth = image.width;
  const sourceHeight = image.height;
  if (targetWidth === sourceWidth && targetHeight === sourceHeight) return copyPixels(image);
  const premultiplied = new Float32Array(sourceWidth * sourceHeight * 4);
  for (let index = 0; index < sourceWidth * sourceHeight; index++) {
    const offset = index * 4;
    const alpha = image.data[offset + 3];
    premultiplied[offset] = image.data[offset] * alpha / 255;
    premultiplied[offset + 1] = image.data[offset + 1] * alpha / 255;
    premultiplied[offset + 2] = image.data[offset + 2] * alpha / 255;
    premultiplied[offset + 3] = alpha;
  }
  const horizontal = new Float32Array(targetWidth * sourceHeight * 4);
  const scaleX = sourceWidth / targetWidth;
  for (let y = 0; y < sourceHeight; y++) {
    for (let x = 0; x < targetWidth; x++) {
      const center = (x + 0.5) * scaleX - 0.5;
      const start = Math.floor(center) - 2;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let total = 0;
      for (let sx = Math.max(0, start); sx <= Math.min(sourceWidth - 1, start + 5); sx++) {
        const weight = lanczosWeight(center - sx);
        if (!weight) continue;
        const offset = (y * sourceWidth + sx) * 4;
        r += premultiplied[offset] * weight;
        g += premultiplied[offset + 1] * weight;
        b += premultiplied[offset + 2] * weight;
        a += premultiplied[offset + 3] * weight;
        total += weight;
      }
      if (!total) {
        const nearest = clamp(Math.round(center), 0, sourceWidth - 1);
        const offset = (y * sourceWidth + nearest) * 4;
        horizontal[(y * targetWidth + x) * 4] = premultiplied[offset];
        horizontal[(y * targetWidth + x) * 4 + 1] = premultiplied[offset + 1];
        horizontal[(y * targetWidth + x) * 4 + 2] = premultiplied[offset + 2];
        horizontal[(y * targetWidth + x) * 4 + 3] = premultiplied[offset + 3];
      } else {
        const offset = (y * targetWidth + x) * 4;
        horizontal[offset] = r / total;
        horizontal[offset + 1] = g / total;
        horizontal[offset + 2] = b / total;
        horizontal[offset + 3] = a / total;
      }
    }
  }
  const data = new Uint8ClampedArray(targetWidth * targetHeight * 4);
  const scaleY = sourceHeight / targetHeight;
  for (let y = 0; y < targetHeight; y++) {
    const center = (y + 0.5) * scaleY - 0.5;
    const start = Math.floor(center) - 2;
    for (let x = 0; x < targetWidth; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let total = 0;
      for (let sy = Math.max(0, start); sy <= Math.min(sourceHeight - 1, start + 5); sy++) {
        const weight = lanczosWeight(center - sy);
        if (!weight) continue;
        const offset = (sy * targetWidth + x) * 4;
        r += horizontal[offset] * weight;
        g += horizontal[offset + 1] * weight;
        b += horizontal[offset + 2] * weight;
        a += horizontal[offset + 3] * weight;
        total += weight;
      }
      if (!total) {
        const nearest = clamp(Math.round(center), 0, sourceHeight - 1);
        const offset = (nearest * targetWidth + x) * 4;
        r = horizontal[offset];
        g = horizontal[offset + 1];
        b = horizontal[offset + 2];
        a = horizontal[offset + 3];
      } else {
        r /= total;
        g /= total;
        b /= total;
        a /= total;
      }
      const offset = (y * targetWidth + x) * 4;
      const alpha = clamp(a, 0, 255);
      data[offset] = alpha > 0 ? r * 255 / alpha : 0;
      data[offset + 1] = alpha > 0 ? g * 255 / alpha : 0;
      data[offset + 2] = alpha > 0 ? b * 255 / alpha : 0;
      data[offset + 3] = alpha;
    }
  }
  return { width: targetWidth, height: targetHeight, data };
}

/** Separable sliding-window box blur (radius clamped 1..8), RGB only. */
export function boxBlurRadiusPixels(image: PixelImage, radius = 2): PixelImage {
  const width = Math.max(0, Math.floor(image.width));
  const height = Math.max(0, Math.floor(image.height));
  const r = Math.max(1, Math.min(8, Math.round(radius) || 1));
  const source = image.data;
  const horizontal = new Uint8ClampedArray(source.length);
  const output = new Uint8ClampedArray(source.length);
  const windowSize = r * 2 + 1;
  for (let y = 0; y < height; y++) {
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    for (let x = -r; x <= r; x++) {
      const xx = Math.max(0, Math.min(width - 1, x));
      const offset = (y * width + xx) * 4;
      sumR += source[offset];
      sumG += source[offset + 1];
      sumB += source[offset + 2];
    }
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      horizontal[offset] = sumR / windowSize;
      horizontal[offset + 1] = sumG / windowSize;
      horizontal[offset + 2] = sumB / windowSize;
      horizontal[offset + 3] = source[offset + 3];
      const outX = Math.min(width - 1, x + r + 1);
      const inX = Math.max(0, x - r);
      const outOffset = (y * width + outX) * 4;
      const inOffset = (y * width + inX) * 4;
      sumR += source[outOffset] - source[inOffset];
      sumG += source[outOffset + 1] - source[inOffset + 1];
      sumB += source[outOffset + 2] - source[inOffset + 2];
    }
  }
  for (let x = 0; x < width; x++) {
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    for (let y = -r; y <= r; y++) {
      const yy = Math.max(0, Math.min(height - 1, y));
      const offset = (yy * width + x) * 4;
      sumR += horizontal[offset];
      sumG += horizontal[offset + 1];
      sumB += horizontal[offset + 2];
    }
    for (let y = 0; y < height; y++) {
      const offset = (y * width + x) * 4;
      output[offset] = sumR / windowSize;
      output[offset + 1] = sumG / windowSize;
      output[offset + 2] = sumB / windowSize;
      output[offset + 3] = source[offset + 3];
      const outY = Math.min(height - 1, y + r + 1);
      const inY = Math.max(0, y - r);
      const outOffset = (outY * width + x) * 4;
      const inOffset = (inY * width + x) * 4;
      sumR += horizontal[outOffset] - horizontal[inOffset];
      sumG += horizontal[outOffset + 1] - horizontal[inOffset + 1];
      sumB += horizontal[outOffset + 2] - horizontal[inOffset + 2];
    }
  }
  return { width, height, data: output };
}

function convolve3x3(source: Float32Array, width: number, height: number, kernel: readonly number[]): Float32Array {
  const output = new Float32Array(source.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let ky = -1; ky <= 1; ky++) {
        const yy = Math.max(0, Math.min(height - 1, y + ky));
        for (let kx = -1; kx <= 1; kx++) {
          const xx = Math.max(0, Math.min(width - 1, x + kx));
          sum += source[(yy * width + xx)] * kernel[(ky + 1) * 3 + kx + 1];
        }
      }
      output[y * width + x] = sum;
    }
  }
  return output;
}

/**
 * Richardson–Lucy deconvolution against a small Gaussian blur kernel —
 * the standard way to partly undo optical/camera blur. It recovers edge
 * contrast that sharpening alone cannot, at the cost of some ringing on
 * very soft images, so strength/iterations are deliberately modest and
 * the result is blended back toward the input.
 */
export function richardsonLucyPixels(image: PixelImage, iterations = 6, strength = 0.7): PixelImage {
  const width = Math.max(0, Math.floor(image.width));
  const height = Math.max(0, Math.floor(image.height));
  const output = copyPixels(image);
  if (width < 3 || height < 3) return output;
  const turns = Math.max(1, Math.min(12, Math.round(iterations) || 1));
  const blend = Math.max(0, Math.min(1, finite(strength, 0.7)));
  if (!blend) return output;
  const kernel = [1 / 16, 2 / 16, 1 / 16, 2 / 16, 4 / 16, 2 / 16, 1 / 16, 2 / 16, 1 / 16];
  const count = width * height;
  for (let channel = 0; channel < 3; channel++) {
    const observed = new Float32Array(count);
    for (let i = 0; i < count; i++) observed[i] = image.data[i * 4 + channel];
    let estimate = new Float32Array(observed);
    for (let turn = 0; turn < turns; turn++) {
      const blurred = convolve3x3(estimate, width, height, kernel);
      const ratio = new Float32Array(count);
      for (let i = 0; i < count; i++) ratio[i] = observed[i] / (blurred[i] + 1e-4);
      const correction = convolve3x3(ratio, width, height, kernel);
      for (let i = 0; i < count; i++) estimate[i] *= correction[i];
    }
    for (let i = 0; i < count; i++) {
      const offset = i * 4 + channel;
      const recovered = estimate[i];
      output.data[offset] = image.data[offset] + (recovered - image.data[offset]) * blend;
    }
  }
  return output;
}

export interface EnhanceOptions {
  denoise?: number;
  sharpen?: number;
  clarity?: number;
}

/**
 * Photo enhancement pipeline: edge-preserving denoise first (so sharpening
 * does not amplify noise), then Richardson–Lucy deconvolution for blur,
 * then multi-scale unsharp mask, plus a gentle contrast/saturation lift.
 * This recovers perceived sharpness from soft photos; it cannot invent
 * detail that the sensor never captured.
 */
export function enhanceClarityPixels(image: PixelImage, options: EnhanceOptions = {}): PixelImage {
  const denoise = clamp(finite(options.denoise ?? 20, 20), 0, 100);
  const sharpen = clamp(finite(options.sharpen ?? 30, 30), 0, 100);
  const clarity = clamp(finite(options.clarity ?? 50, 50), 0, 100);
  let result = denoise > 0 ? denoisePixels(image, denoise) : copyPixels(image);
  const pixels = result.width * result.height;
  if (clarity > 0) {
    const iterations = pixels > 4_000_000 ? 4 : Math.round(3 + (clarity / 100) * 7);
    result = richardsonLucyPixels(result, iterations, 0.35 + (clarity / 100) * 0.5);
  }
  if (sharpen > 0) {
    const fine = sharpen * 0.55;
    const wide = sharpen * 0.35;
    result = unsharpMaskRadius(result, fine, 1);
    result = unsharpMaskRadius(result, wide, 3);
  }
  if (clarity > 0 || sharpen > 0) {
    result = applyGrading(result, {
      contrast: clarity * 0.12,
      saturation: clarity * 0.12,
      vibrance: clarity * 0.08,
    });
  }
  return result;
}

function unsharpMaskRadius(image: PixelImage, amount: number, radius: number): PixelImage {
  const strength = clamp(finite(amount, 0), 0, 100) / 100;
  const output = copyPixels(image);
  if (!strength) return output;
  const blurred = boxBlurRadiusPixels(image, radius);
  for (let index = 0; index < output.width * output.height; index++) {
    const offset = index * 4;
    for (let channel = 0; channel < 3; channel++) {
      output.data[offset + channel] = image.data[offset + channel]
        + (image.data[offset + channel] - blurred.data[offset + channel]) * strength;
    }
  }
  return output;
}

export interface FloodFillColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

/**
 * Tolerance flood fill: replaces the contiguous region whose pixels are
 * within `tolerance` (max per-channel difference) of the seed pixel.
 */
export function floodFillPixels(
  image: PixelImage,
  startX: number,
  startY: number,
  fill: FloodFillColor,
  tolerance = 32,
): PixelImage {
  const width = Math.max(0, Math.floor(image.width));
  const height = Math.max(0, Math.floor(image.height));
  const output = new Uint8ClampedArray(image.data);
  if (!width || !height) return { width, height, data: output };
  const tol = clamp(Math.round(finite(tolerance, 32)), 0, 255);
  const sx = Math.max(0, Math.min(width - 1, Math.floor(finite(startX, 0))));
  const sy = Math.max(0, Math.min(height - 1, Math.floor(finite(startY, 0))));
  const seedOffset = (sy * width + sx) * 4;
  const targetR = image.data[seedOffset];
  const targetG = image.data[seedOffset + 1];
  const targetB = image.data[seedOffset + 2];
  const targetA = image.data[seedOffset + 3];
  if (targetR === fill.r && targetG === fill.g && targetB === fill.b && targetA === fill.a) {
    return { width, height, data: output };
  }
  const matches = (offset: number) => Math.max(
    Math.abs(image.data[offset] - targetR),
    Math.abs(image.data[offset + 1] - targetG),
    Math.abs(image.data[offset + 2] - targetB),
    Math.abs(image.data[offset + 3] - targetA),
  ) <= tol;
  const visited = new Uint8Array(width * height);
  const stack: number[] = [sy * width + sx];
  while (stack.length) {
    const pixelIndex = stack.pop()!;
    if (visited[pixelIndex]) continue;
    visited[pixelIndex] = 1;
    const offset = pixelIndex * 4;
    if (!matches(offset)) continue;
    output[offset] = fill.r;
    output[offset + 1] = fill.g;
    output[offset + 2] = fill.b;
    output[offset + 3] = fill.a;
    const x = pixelIndex % width;
    const y = Math.floor(pixelIndex / width);
    if (x > 0) stack.push(pixelIndex - 1);
    if (x < width - 1) stack.push(pixelIndex + 1);
    if (y > 0) stack.push(pixelIndex - width);
    if (y < height - 1) stack.push(pixelIndex + width);
  }
  return { width, height, data: output };
}

export interface Histogram {
  bins: number;
  red: number[];
  green: number[];
  blue: number[];
  alpha: number[];
}

export function computeHistogram(image: PixelImage, bins = 64): Histogram {
  const count = Math.max(8, Math.min(256, Math.round(finite(bins, 64)) || 64));
  const red = new Array<number>(count).fill(0);
  const green = new Array<number>(count).fill(0);
  const blue = new Array<number>(count).fill(0);
  const alpha = new Array<number>(count).fill(0);
  const pixels = Math.max(0, Math.floor(image.width)) * Math.max(0, Math.floor(image.height));
  const stride = pixels > 1_000_000 ? Math.ceil(pixels / 1_000_000) : 1;
  for (let i = 0; i < pixels; i += stride) {
    const offset = i * 4;
    if (offset + 3 >= image.data.length) break;
    red[Math.min(count - 1, (image.data[offset] * count) >> 8)] += 1;
    green[Math.min(count - 1, (image.data[offset + 1] * count) >> 8)] += 1;
    blue[Math.min(count - 1, (image.data[offset + 2] * count) >> 8)] += 1;
    alpha[Math.min(count - 1, (image.data[offset + 3] * count) >> 8)] += 1;
  }
  return { bins: count, red, green, blue, alpha };
}

export function upscalePixels(
  image: PixelImage,
  width: number,
  height: number,
  denoise = 20,
  sharpen = 30,
): PixelImage {
  let result = denoise > 0 ? denoisePixels(image, denoise) : copyPixels(image);
  if (result.width !== Math.floor(width) || result.height !== Math.floor(height)) {
    result = lanczosResize(result, width, height);
  }
  return sharpen > 0 ? unsharpPixels(result, sharpen) : result;
}
