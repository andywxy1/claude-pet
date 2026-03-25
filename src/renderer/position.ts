/**
 * Pet position management for claude-pet.
 *
 * Calculates ground position, home position, and handles movement
 * interpolation between current and target positions.
 *
 * Terminal resize events are handled by recalculating the home and
 * ground positions.
 */

// ---------------------------------------------------------------------------
// Position calculation
// ---------------------------------------------------------------------------

/**
 * The pet's "ground row" — where the bottom of the sprite sits.
 *
 * This is calculated as terminal rows minus a configurable offset.
 * The offset accounts for the input block and metrics bar at the bottom.
 *
 * @param termRows     Total terminal rows.
 * @param groundOffset Rows from bottom to the pet's ground level (default 4).
 * @returns            1-based row number for the ground.
 */
export function calculateGroundRow(termRows: number, groundOffset = 4): number {
  return Math.max(1, termRows - groundOffset);
}

/**
 * The pet's home column — default resting horizontal position.
 *
 * Placed at ~65% of terminal width, keeping it right-of-center
 * and out of the way of prompt text.
 *
 * @param termCols  Total terminal columns.
 * @returns         1-based column number for home.
 */
export function calculateHomeCol(termCols: number): number {
  return Math.max(1, Math.round(termCols * 0.65));
}

/**
 * Calculate the sprite's top-left row given its ground row and
 * height in terminal cell rows.
 *
 * @param groundRow     The row the sprite rests on.
 * @param spriteRows    Height of the sprite in terminal rows.
 * @returns             1-based top-left row for sprite placement.
 */
export function spriteTopRow(groundRow: number, spriteRows: number): number {
  return Math.max(1, groundRow - spriteRows + 1);
}

// ---------------------------------------------------------------------------
// Movement interpolation
// ---------------------------------------------------------------------------

export interface Position {
  x: number;
  y: number;
}

/**
 * Linearly interpolate (lerp) from the current position toward the target.
 *
 * Moves at most `speed` cells per call.  Returns the target directly
 * if within `speed` distance.
 *
 * @param current  Current position.
 * @param target   Target position.
 * @param speed    Maximum cells to move per tick.
 * @returns        New position (clamped to integer cells).
 */
export function interpolatePosition(
  current: Position,
  target: Position,
  speed: number,
): Position {
  const dx = target.x - current.x;
  const dy = target.y - current.y;
  const dist = Math.sqrt(dx * dx + dy * dy);

  if (dist <= speed) {
    return { x: target.x, y: target.y };
  }

  const ratio = speed / dist;
  return {
    x: Math.round(current.x + dx * ratio),
    y: Math.round(current.y + dy * ratio),
  };
}

// ---------------------------------------------------------------------------
// Terminal size tracking
// ---------------------------------------------------------------------------

export interface TerminalSize {
  cols: number;
  rows: number;
}

/**
 * Get the current terminal size.
 *
 * When stdout is a pipe (as with Claude Code's statusLine), process.stdout
 * has no columns/rows.  We fall back to COLUMNS/LINES env vars, and finally
 * to safe defaults.
 */
export function getTerminalSize(): TerminalSize {
  // Prefer stdout if it is a TTY (direct execution)
  if (process.stdout.columns && process.stdout.rows) {
    return { cols: process.stdout.columns, rows: process.stdout.rows };
  }

  // When stdout is piped, try environment variables (set by the shell or
  // updated by SIGWINCH handlers).
  const envCols = parseInt(process.env.COLUMNS ?? '', 10);
  const envRows = parseInt(process.env.LINES ?? '', 10);
  if (envCols > 0 && envRows > 0) {
    return { cols: envCols, rows: envRows };
  }

  // Last resort: try reading from stderr (which may still be a TTY)
  if (process.stderr.columns && process.stderr.rows) {
    return { cols: process.stderr.columns, rows: process.stderr.rows };
  }

  return { cols: envCols || 80, rows: envRows || 24 };
}

/**
 * Install a resize handler that calls the callback whenever the terminal
 * size changes.  Returns a cleanup function.
 *
 * Uses SIGWINCH instead of the stdout 'resize' event because stdout is a
 * pipe when spawned by Claude Code — the 'resize' event never fires on
 * piped streams.  SIGWINCH is delivered to the process regardless of
 * stdout's type.
 */
export function onTerminalResize(callback: (size: TerminalSize) => void): () => void {
  const handler = (): void => {
    try {
      callback(getTerminalSize());
    } catch {
      // Swallow resize handler errors
    }
  };

  process.on('SIGWINCH', handler);

  return () => {
    process.removeListener('SIGWINCH', handler);
  };
}
