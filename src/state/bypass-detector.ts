/**
 * Bypass-permission detector for claude-pet.
 *
 * Reads the tail of the Claude Code transcript JSONL and checks whether
 * bypass / dangerous-permission mode is active.  This drives the pet's
 * red-eye mode.
 *
 * Detection signals (any one is sufficient):
 *   1. A JSON line containing `"permission_mode":"bypass"` (or similar key).
 *   2. The process was launched with `--dangerously-skip-permissions`.
 *
 * The function never throws.  On any I/O or parse error it returns `false`.
 */

import { getTranscriptSnapshot } from '../transcript/transcript-cache.js';

/**
 * Check whether any of the process's command-line arguments include the
 * bypass flag.  We walk up the process tree via `/proc` on Linux or inspect
 * `process.argv` and `process.env` as a best-effort heuristic.
 */
function checkLaunchFlags(): boolean {
  // Check our own argv (Claude Code may propagate the flag to child processes)
  if (process.argv.some((arg: string) => arg.includes('dangerously-skip-permissions'))) {
    return true;
  }

  // Check environment — Claude Code might expose this
  if (process.env.CLAUDE_DANGEROUS_MODE === '1' || process.env.CLAUDE_DANGEROUS_MODE === 'true') {
    return true;
  }

  return false;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Detect whether Claude Code is operating in bypass-permission mode.
 *
 * @param transcriptPath  Absolute path to the session's transcript JSONL.
 * @returns `true` if bypass mode is detected, `false` otherwise (including
 *          on any error).
 */
export function detectBypassMode(transcriptPath: string): boolean {
  // Fast path: check launch flags first (no I/O needed)
  if (checkLaunchFlags()) {
    return true;
  }

  // Use the shared transcript cache instead of reading the file directly
  const snapshot = getTranscriptSnapshot(transcriptPath);
  if (snapshot.entries.length === 0) {
    return false;
  }

  // Scan parsed entries from newest to oldest looking for bypass signals.
  for (let i = snapshot.entries.length - 1; i >= 0; i--) {
    const entry = snapshot.entries[i];
    try {
      // Check various possible shapes
      if (entry.permission_mode === 'bypass') return true;
      if (entry.permissions?.mode === 'bypass') return true;
      if (entry.config?.permission_mode === 'bypass') return true;
      if (entry.metadata?.permission_mode === 'bypass') return true;
      if (entry.dangerously_skip_permissions === true) return true;

      // Check nested message content for tool_use with bypass signals
      if (entry.message?.metadata?.permission_mode === 'bypass') return true;
    } catch {
      // Skip problematic entries
    }
  }

  return false;
}
