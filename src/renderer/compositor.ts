/**
 * Sprite layer compositing for claude-pet.
 *
 * Takes an array of PNG buffers (layers bottom-to-top), alpha-blends them
 * into a single image, and returns the composited PNG buffer.
 *
 * Uses `pngjs` for all PNG decode/encode operations.
 * Results are cached by a string key derived from the layer combination.
 */

import { PNG } from 'pngjs';

// ---------------------------------------------------------------------------
// Cache
// ---------------------------------------------------------------------------

const frameCache = new Map<string, Buffer>();
const MAX_CACHE_SIZE = 64;

// ---------------------------------------------------------------------------
// Alpha compositing (premultiplied alpha-over)
// ---------------------------------------------------------------------------

/**
 * Blend source layer onto destination layer in-place.
 * Both must be the same dimensions.  Uses standard alpha-over compositing.
 *
 * dst is modified in place.
 */
function alphaBlend(dst: PNG, src: PNG): void {
  const len = dst.width * dst.height * 4;

  for (let i = 0; i < len; i += 4) {
    const srcR = src.data[i];
    const srcG = src.data[i + 1];
    const srcB = src.data[i + 2];
    const srcA = src.data[i + 3] / 255;

    if (srcA === 0) continue;  // Fully transparent source pixel — skip

    const dstR = dst.data[i];
    const dstG = dst.data[i + 1];
    const dstB = dst.data[i + 2];
    const dstA = dst.data[i + 3] / 255;

    if (srcA === 1) {
      // Fully opaque source — overwrite
      dst.data[i] = srcR;
      dst.data[i + 1] = srcG;
      dst.data[i + 2] = srcB;
      dst.data[i + 3] = 255;
      continue;
    }

    // Standard alpha-over
    const outA = srcA + dstA * (1 - srcA);

    if (outA === 0) {
      dst.data[i] = 0;
      dst.data[i + 1] = 0;
      dst.data[i + 2] = 0;
      dst.data[i + 3] = 0;
      continue;
    }

    dst.data[i] = Math.round((srcR * srcA + dstR * dstA * (1 - srcA)) / outA);
    dst.data[i + 1] = Math.round((srcG * srcA + dstG * dstA * (1 - srcA)) / outA);
    dst.data[i + 2] = Math.round((srcB * srcA + dstB * dstA * (1 - srcA)) / outA);
    dst.data[i + 3] = Math.round(outA * 255);
  }
}

// ---------------------------------------------------------------------------
// PNG decode/encode helpers
// ---------------------------------------------------------------------------

/**
 * Synchronously decode a PNG buffer into a PNG object with RGBA data.
 */
function decodePNG(buf: Buffer): PNG {
  return PNG.sync.read(buf);
}

/**
 * Synchronously encode a PNG object back to a buffer.
 */
function encodePNG(png: PNG): Buffer {
  return PNG.sync.write(png);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Composite multiple PNG layers (bottom-to-top) into a single PNG.
 *
 * @param layers    Array of raw PNG file buffers, ordered bottom-to-top.
 * @param cacheKey  Optional string key for caching.  If provided and a
 *                  cached result exists, returns the cached buffer.
 * @returns         Composited PNG file buffer.
 */
export function compositeLayers(layers: Buffer[], cacheKey?: string): Buffer {
  if (layers.length === 0) {
    return createTransparentPNG(64, 64);
  }

  // Check cache
  if (cacheKey) {
    const cached = frameCache.get(cacheKey);
    if (cached) return cached;
  }

  // Single layer — return as-is
  if (layers.length === 1) {
    const result = layers[0];
    if (cacheKey) cacheResult(cacheKey, result);
    return result;
  }

  // Decode all layers
  const decoded = layers.map(decodePNG);

  // Use the first layer as the destination (clone it)
  const base = decoded[0];
  const result = new PNG({ width: base.width, height: base.height });
  base.data.copy(result.data);

  // Blend remaining layers on top
  for (let i = 1; i < decoded.length; i++) {
    const layer = decoded[i];
    // Only blend if dimensions match
    if (layer.width === result.width && layer.height === result.height) {
      alphaBlend(result, layer);
    }
  }

  const encoded = encodePNG(result);

  if (cacheKey) {
    cacheResult(cacheKey, encoded);
  }

  return encoded;
}

/**
 * Create a fully transparent PNG of the given dimensions.
 */
export function createTransparentPNG(width: number, height: number): Buffer {
  const png = new PNG({ width, height });
  png.data.fill(0);
  return encodePNG(png);
}

/**
 * Clear the compositing cache.
 */
export function clearCompositeCache(): void {
  frameCache.clear();
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function cacheResult(key: string, buf: Buffer): void {
  // Evict oldest entries if cache is full
  if (frameCache.size >= MAX_CACHE_SIZE) {
    const firstKey = frameCache.keys().next().value;
    if (firstKey !== undefined) {
      frameCache.delete(firstKey);
    }
  }
  frameCache.set(key, buf);
}
