/**
 * Shared transcript file cache for claude-pet.
 *
 * Reads the transcript file once per evaluation tick and provides the raw
 * text and parsed JSONL entries to all consumers (thinking-tracker,
 * bypass-detector, parser).
 *
 * Uses mtime/size validation to skip re-reading when the file has not
 * changed — the same pattern already proven in parser.ts.
 */

import * as fs from 'node:fs';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Read the last 64 KB of the transcript — covers all consumer needs. */
const TAIL_BYTES = 65_536;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface TranscriptSnapshot {
  /** Raw UTF-8 text of the file tail (last 64 KB). */
  text: string;
  /** Parsed JSONL entries (invalid lines skipped). */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  entries: any[];
}

interface CacheState {
  mtime: number;
  size: number;
  snapshot: TranscriptSnapshot;
}

// ---------------------------------------------------------------------------
// Module state
// ---------------------------------------------------------------------------

let cached: CacheState | null = null;

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function readTail(filePath: string): string {
  try {
    const fd = fs.openSync(filePath, 'r');
    try {
      const stats = fs.fstatSync(fd);
      const size = stats.size;
      const start = Math.max(0, size - TAIL_BYTES);
      const length = Math.min(size, TAIL_BYTES);
      const buffer = Buffer.alloc(length);
      fs.readSync(fd, buffer, 0, length, start);
      return buffer.toString('utf-8');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return '';
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function parseJsonlTail(text: string): any[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const results: any[] = [];
  const lines = text.split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    try {
      results.push(JSON.parse(trimmed));
    } catch {
      // Skip malformed lines (first line may be truncated from tail read)
    }
  }
  return results;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

const EMPTY_SNAPSHOT: TranscriptSnapshot = { text: '', entries: [] };

/**
 * Get a snapshot of the transcript file.  Returns cached data if the file
 * has not changed (same mtime and size).  All consumers should call this
 * instead of reading the file themselves.
 */
export function getTranscriptSnapshot(transcriptPath: string): TranscriptSnapshot {
  if (!transcriptPath) return EMPTY_SNAPSHOT;

  try {
    const stats = fs.statSync(transcriptPath);
    const mtime = stats.mtimeMs;
    const size = stats.size;

    // Cache hit — file unchanged
    if (cached && cached.mtime === mtime && cached.size === size) {
      return cached.snapshot;
    }

    // Cache miss — re-read
    const text = readTail(transcriptPath);
    if (text.length === 0) return EMPTY_SNAPSHOT;

    const entries = parseJsonlTail(text);
    const snapshot: TranscriptSnapshot = { text, entries };

    cached = { mtime, size, snapshot };
    return snapshot;
  } catch {
    return EMPTY_SNAPSHOT;
  }
}

/**
 * Clear the cache.  Useful for testing.
 */
export function clearTranscriptSnapshotCache(): void {
  cached = null;
}
