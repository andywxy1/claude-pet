/**
 * Transcript JSONL parser for claude-pet.
 *
 * Reads the tail of Claude Code's transcript file to extract activity
 * information: running tools, completed tools, agent activity, and
 * idle state.
 *
 * Uses a tail-read approach (last 64KB) with mtime/size cache validation
 * to avoid re-parsing unchanged files.
 */

import { getTranscriptSnapshot } from './transcript-cache.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface TranscriptState {
  currentTool: string | null;
  isAgentTurn: boolean;
  lastToolResult: 'success' | 'error' | null;
  isIdle: boolean;
  lastActivityAt: number;
}

// ---------------------------------------------------------------------------
// Entry shape (used internally)
// ---------------------------------------------------------------------------

interface ParsedEntry {
  role?: string;
  type?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  content?: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  message?: any;
  tool_use_id?: string;
  name?: string;
  is_error?: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: any;
}

// ---------------------------------------------------------------------------
// Activity extraction
// ---------------------------------------------------------------------------

function extractActivity(entries: ParsedEntry[]): TranscriptState {
  const now = Date.now();

  const defaultState: TranscriptState = {
    currentTool: null,
    isAgentTurn: false,
    lastToolResult: null,
    isIdle: true,
    lastActivityAt: now,
  };

  if (entries.length === 0) return defaultState;

  let currentTool: string | null = null;
  let isAgentTurn = false;
  let lastToolResult: 'success' | 'error' | null = null;
  let lastActivityAt = now;

  // Walk the last several entries to find current state
  const recentEntries = entries.slice(-20);

  for (const entry of recentEntries) {
    const role = entry.role ?? entry.type ?? entry.message?.role;

    // Detect agent turns
    if (entry.message?.metadata?.is_agent_turn === true || entry.is_agent_turn === true) {
      isAgentTurn = true;
    }

    // Detect tool use
    if (role === 'assistant') {
      const content = entry.content ?? entry.message?.content;
      if (Array.isArray(content)) {
        for (const block of content) {
          if (block.type === 'tool_use') {
            currentTool = block.name ?? null;
          }
        }
      }
    }

    // Detect tool results
    if (entry.type === 'tool_result' || role === 'tool') {
      lastToolResult = entry.is_error ? 'error' : 'success';
      currentTool = null; // Tool completed
    }
  }

  // Check the very last entry for idle detection
  const last = entries[entries.length - 1];
  const lastRole = last?.role ?? last?.type ?? last?.message?.role;

  // If the last entry is a completed tool result or a finished assistant
  // message, and enough time has passed, consider idle
  const isIdle = (lastRole === 'tool' || last?.type === 'tool_result' || currentTool === null)
    && !isThinkingFromLastEntry(last);

  return {
    currentTool,
    isAgentTurn,
    lastToolResult,
    isIdle,
    lastActivityAt,
  };
}

function isThinkingFromLastEntry(entry: ParsedEntry | undefined): boolean {
  if (!entry) return false;
  const role = entry.role ?? entry.type ?? entry.message?.role;
  if (role === 'user') return true;
  if (role === 'assistant') return true;
  return false;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Parse the transcript file and return structured activity state.
 *
 * Uses mtime/size validation to avoid re-parsing unchanged files.
 *
 * @param transcriptPath  Absolute path to the transcript JSONL file.
 * @returns               Parsed transcript state.
 */
export function parseTranscript(transcriptPath: string): TranscriptState {
  const defaultState: TranscriptState = {
    currentTool: null,
    isAgentTurn: false,
    lastToolResult: null,
    isIdle: true,
    lastActivityAt: Date.now(),
  };

  if (!transcriptPath) return defaultState;

  try {
    const snapshot = getTranscriptSnapshot(transcriptPath);
    if (snapshot.entries.length === 0) return defaultState;

    return extractActivity(snapshot.entries as ParsedEntry[]);
  } catch {
    return defaultState;
  }
}

/**
 * Clear the transcript parse cache (delegates to shared cache).
 */
export { clearTranscriptSnapshotCache as clearTranscriptCache } from './transcript-cache.js';
