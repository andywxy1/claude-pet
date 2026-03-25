/**
 * Sprite asset management for claude-pet.
 *
 * Loads PNG sprite files from the assets/ directory.  When real assets
 * are not available, generates placeholder sprites programmatically
 * using pngjs (colored rectangles on transparent backgrounds).
 *
 * Placeholder dimensions per model:
 *   Opus:   48x56 purple (#8B5CF6) centered on 64x64 transparent
 *   Sonnet: 40x48 orange (#F97316) centered on 64x64 transparent
 *   Haiku:  32x40 cyan   (#22D3EE) centered on 64x64 transparent
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { PNG } from 'pngjs';
import type { PetState } from '../types.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const FRAME_SIZE = 64;

interface PlaceholderSpec {
  width: number;
  height: number;
  r: number;
  g: number;
  b: number;
}

const BODY_SPECS: Record<string, PlaceholderSpec> = {
  opus:   { width: 48, height: 56, r: 0x8B, g: 0x5C, b: 0xF6 },
  sonnet: { width: 40, height: 48, r: 0xF9, g: 0x73, b: 0x16 },
  haiku:  { width: 32, height: 40, r: 0x22, g: 0xD3, b: 0xEE },
};

// ---------------------------------------------------------------------------
// Placeholder generation
// ---------------------------------------------------------------------------

/**
 * Create a placeholder PNG: a colored rectangle centered on a
 * transparent 64x64 canvas.
 */
function generatePlaceholder(spec: PlaceholderSpec): Buffer {
  const png = new PNG({ width: FRAME_SIZE, height: FRAME_SIZE });
  // Fill with transparent
  png.data.fill(0);

  const offsetX = Math.floor((FRAME_SIZE - spec.width) / 2);
  const offsetY = Math.floor((FRAME_SIZE - spec.height) / 2);

  for (let y = offsetY; y < offsetY + spec.height; y++) {
    for (let x = offsetX; x < offsetX + spec.width; x++) {
      const idx = (y * FRAME_SIZE + x) * 4;
      png.data[idx] = spec.r;
      png.data[idx + 1] = spec.g;
      png.data[idx + 2] = spec.b;
      png.data[idx + 3] = 255; // fully opaque
    }
  }

  return PNG.sync.write(png);
}

/**
 * Generate a simple expression overlay — a small detail on the face area.
 * For placeholders these are subtle markers to differentiate expressions.
 */
function generateExpressionPlaceholder(color: { r: number; g: number; b: number }): Buffer {
  const png = new PNG({ width: FRAME_SIZE, height: FRAME_SIZE });
  png.data.fill(0);

  // Draw a small rectangle in the "face" area (upper center)
  const cx = FRAME_SIZE / 2;
  const cy = 18;
  const size = 6;

  for (let y = cy - size; y < cy + size; y++) {
    for (let x = cx - size; x < cx + size; x++) {
      if (x >= 0 && x < FRAME_SIZE && y >= 0 && y < FRAME_SIZE) {
        const idx = (y * FRAME_SIZE + x) * 4;
        png.data[idx] = color.r;
        png.data[idx + 1] = color.g;
        png.data[idx + 2] = color.b;
        png.data[idx + 3] = 200;
      }
    }
  }

  return PNG.sync.write(png);
}

/**
 * Generate a transparent 64x64 PNG (empty layer).
 */
function generateEmptyLayer(): Buffer {
  const png = new PNG({ width: FRAME_SIZE, height: FRAME_SIZE });
  png.data.fill(0);
  return PNG.sync.write(png);
}

// ---------------------------------------------------------------------------
// Asset cache
// ---------------------------------------------------------------------------

const assetCache = new Map<string, Buffer>();

// ---------------------------------------------------------------------------
// Asset loading
// ---------------------------------------------------------------------------

/**
 * Try to load a PNG from the assets directory.  Returns null if not found.
 */
function loadAssetFile(assetsDir: string, relativePath: string): Buffer | null {
  try {
    const fullPath = path.join(assetsDir, relativePath);
    if (fs.existsSync(fullPath)) {
      return fs.readFileSync(fullPath);
    }
  } catch {
    // Asset not found or unreadable
  }
  return null;
}

// ---------------------------------------------------------------------------
// Layer registry — maps PetState fields to asset paths
// ---------------------------------------------------------------------------

/**
 * Determine which sprite layers to load for the current PetState.
 * Returns an array of asset keys (bottom-to-top layer order).
 */
export function selectLayerKeys(pet: PetState): string[] {
  const keys: string[] = [];

  // Layer 1: Body
  keys.push(`body/${pet.body_variant}`);

  // Layer 2: Locomotion
  keys.push(`locomotion/${pet.locomotion}-${pet.frame_index + 1}`);

  // Layer 3: Eyes
  keys.push(`eyes/${pet.eye_mode}`);

  // Layer 4: Expression
  keys.push(`expression/${pet.expression}`);

  // Layer 5: Accessories (conditional)
  if (pet.expression === 'strained') {
    keys.push('accessory/sweat');
  }

  return keys;
}

/**
 * Build a cache key string from the layer keys.
 */
export function layerCacheKey(keys: string[]): string {
  return keys.join('|');
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Load or generate all sprite layers for a given PetState.
 *
 * First attempts to load from the assets directory.  Falls back to
 * programmatically generated placeholders.
 *
 * @param pet        Current PetState.
 * @param assetsDir  Path to the assets/ directory (optional).
 * @returns          Array of PNG buffers, ordered bottom-to-top.
 */
export function loadSpriteLayers(pet: PetState, assetsDir?: string): Buffer[] {
  const keys = selectLayerKeys(pet);
  const layers: Buffer[] = [];

  for (const key of keys) {
    // Check cache
    let buf = assetCache.get(key);
    if (buf) {
      layers.push(buf);
      continue;
    }

    // Try loading from disk
    if (assetsDir) {
      const fileBuf = loadAssetFile(assetsDir, `${key}.png`);
      if (fileBuf) {
        assetCache.set(key, fileBuf);
        layers.push(fileBuf);
        continue;
      }
    }

    // Generate placeholder
    buf = generatePlaceholderForKey(key);
    assetCache.set(key, buf);
    layers.push(buf);
  }

  return layers;
}

/**
 * Clear all cached sprite assets.
 */
export function clearSpriteCache(): void {
  assetCache.clear();
}

// ---------------------------------------------------------------------------
// Placeholder routing
// ---------------------------------------------------------------------------

function generatePlaceholderForKey(key: string): Buffer {
  // Body variants
  if (key.startsWith('body/')) {
    const variant = key.replace('body/', '');
    const spec = BODY_SPECS[variant];
    if (spec) return generatePlaceholder(spec);
    return generatePlaceholder(BODY_SPECS.sonnet);
  }

  // Locomotion — use a slightly shifted body to indicate motion
  if (key.startsWith('locomotion/')) {
    // Return an empty overlay; the body layer provides the shape
    return generateEmptyLayer();
  }

  // Eyes
  if (key === 'eyes/normal') {
    return generateExpressionPlaceholder({ r: 255, g: 255, b: 255 });
  }
  if (key === 'eyes/red') {
    return generateExpressionPlaceholder({ r: 255, g: 40, b: 40 });
  }

  // Expressions
  if (key.startsWith('expression/')) {
    const expr = key.replace('expression/', '');
    const colors: Record<string, { r: number; g: number; b: number }> = {
      neutral:    { r: 200, g: 200, b: 200 },
      curious:    { r: 100, g: 200, b: 255 },
      happy:      { r: 255, g: 220, b: 50 },
      worried:    { r: 200, g: 150, b: 50 },
      tired:      { r: 150, g: 150, b: 180 },
      surprised:  { r: 255, g: 100, b: 100 },
      determined: { r: 100, g: 255, b: 150 },
      strained:   { r: 255, g: 150, b: 50 },
      sleepy:     { r: 120, g: 120, b: 180 },
    };
    const color = colors[expr] ?? { r: 200, g: 200, b: 200 };
    return generateExpressionPlaceholder(color);
  }

  // Accessories
  if (key.startsWith('accessory/')) {
    return generateEmptyLayer();
  }

  return generateEmptyLayer();
}
