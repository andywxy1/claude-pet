/**
 * Thinking-duration tracker for claude-pet.
 *
 * Parses the tail of the transcript JSONL to determine whether Claude is
 * currently "thinking" (processing a request, not idle) and for how long.
 *
 * Detection logic:
 *   - If the most recent transcript entry is an assistant message with no
 *     tool_use, or a tool_use that has no corresponding tool_result yet,
 *     Claude is thinking.
 *   - When thinking begins we record a timestamp and compute duration on
 *     each update.
 *   - Duration maps to a stage: curious (0-10 s), pacing (10-30 s),
 *     sweating (30-60 s), hard_hat (60 s+).
 *
 * The function never throws.  On any I/O or parse error it returns a safe
 * "not thinking" state.
 */

import type { ThinkingState, ThinkingStage } from '../types.js';
import { THINKING_STAGE_MS } from '../constants.js';
import { getTranscriptSnapshot } from '../transcript/transcript-cache.js';

/**
 * Map a duration in milliseconds to a thinking stage.
 */
function durationToStage(ms: number): ThinkingStage {
  if (ms >= THINKING_STAGE_MS.hard_hat) return 'hard_hat';
  if (ms >= THINKING_STAGE_MS.sweating) return 'sweating';
  if (ms >= THINKING_STAGE_MS.pacing)   return 'pacing';
  if (ms >= THINKING_STAGE_MS.curious)  return 'curious';
  return 'none';
}

/**
 * Determine whether Claude is "thinking" based on the last few transcript
 * entries.
 *
 * Heuristics (evaluated on the last entries, newest-first):
 *   1. Last entry is role=user → Claude is about to think (thinking=true).
 *   2. Last entry is role=assistant with tool_use content blocks but no
 *      subsequent tool_result → Claude initiated tool use, waiting for
 *      result (thinking=true, tool is running).
 *   3. Last entry is role=assistant with no tool_use → Claude is mid-
 *      response (thinking=true).
 *   4. Last entry is a tool_result → Claude will process it next, but this
 *      is a brief gap; we consider thinking=true because the assistant turn
 *      is not complete.
 *   5. If we see a completed assistant turn (assistant message followed by
 *      nothing) and no pending tool calls → idle, thinking=false.
 */
function isThinkingFromEntries(entries: any[]): boolean {
  if (entries.length === 0) return false;

  const last = entries[entries.length - 1];

  // Detect role from various transcript formats
  const role = last.role ?? last.type ?? last.message?.role;

  if (role === 'user') {
    // User just sent a message — Claude will start thinking
    return true;
  }

  if (role === 'assistant') {
    // Check for pending tool_use without matching tool_result
    const content = last.content ?? last.message?.content;
    if (Array.isArray(content)) {
      const hasToolUse = content.some(
        (block: any) => block.type === 'tool_use'
      );
      if (hasToolUse) {
        // This is the last entry, so no tool_results have arrived yet
        // for any pending tool_use blocks — Claude is still working.
        return true;
      }
    }
    // Assistant message with text only (no tool_use) — could be mid-stream
    // or completed.  We treat it as "still thinking" since the turn may
    // not be finished.  The caller can refine with InputState timing.
    return true;
  }

  // tool_result — tool just returned, assistant will process next
  if (last.type === 'tool_result' || role === 'tool') {
    return true;
  }

  return false;
}

// ---------------------------------------------------------------------------
// Default state
// ---------------------------------------------------------------------------

const NOT_THINKING: ThinkingState = {
  isThinking: false,
  durationMs: 0,
  startedAt: null,
  stage: 'none',
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Compute the current thinking state from the transcript.
 *
 * @param transcriptPath  Absolute path to the session's transcript JSONL.
 * @param prevState       Previous ThinkingState (used to track startedAt
 *                        across calls).  Pass `undefined` on first call.
 * @returns Updated ThinkingState.
 */
export function updateThinkingState(
  transcriptPath: string,
  prevState?: ThinkingState,
): ThinkingState {
  const snapshot = getTranscriptSnapshot(transcriptPath);
  if (snapshot.entries.length === 0) {
    return NOT_THINKING;
  }

  const thinking = isThinkingFromEntries(snapshot.entries);

  if (!thinking) {
    return NOT_THINKING;
  }

  const now = Date.now();
  const startedAt = prevState?.isThinking ? (prevState.startedAt ?? now) : now;
  const durationMs = now - startedAt;
  const stage = durationToStage(durationMs);

  return {
    isThinking: true,
    durationMs,
    startedAt,
    stage,
  };
}
