/**
 * Metrics bar renderer for claude-pet.
 *
 * Outputs a single ANSI-formatted line that Claude Code displays as the
 * statusLine.  Three layout modes based on terminal width:
 *
 *   Full (>= 100 cols):
 *     Opus 4 | Ctx ▓▓▓▓▓▓▓▓░░ 78% | $1.24 | 5h:45% 7d:12%
 *
 *   Compact (80–99 cols):
 *     O4 | ▓▓▓▓░░ 78% | $1.24 | 45%/12%
 *
 *   Ultra-compact (< 80 cols):
 *     O4 | 78% | $1.24 | 45%/12%
 *
 * All color values use ANSI 256-color codes from the brand guide.
 * The function is pure: it takes state and width, returns a string.
 */

import type { InputState, DerivedState } from '../types.js';
import {
  RESET,
  BOLD,
  COLOR,
  CTX_THRESHOLD,
  RATE_THRESHOLD,
  LAYOUT,
} from '../constants.js';

// ---------------------------------------------------------------------------
// Layout mode
// ---------------------------------------------------------------------------

type LayoutMode = 'full' | 'compact' | 'ultra';

function layoutMode(termWidth: number): LayoutMode {
  if (termWidth >= LAYOUT.fullWidth) return 'full';
  if (termWidth >= LAYOUT.compactWidth) return 'compact';
  return 'ultra';
}

// ---------------------------------------------------------------------------
// Color helpers
// ---------------------------------------------------------------------------

/** Pick a context-bar color based on usage percentage. */
function ctxColor(pct: number): string {
  if (pct >= CTX_THRESHOLD.yellow) return COLOR.rose;
  if (pct >= CTX_THRESHOLD.green)  return COLOR.amber;
  return COLOR.green;
}

/** Pick a rate-limit color based on usage percentage. */
function rateColor(pct: number): string {
  if (pct >= RATE_THRESHOLD.yellow) return COLOR.rose;
  if (pct >= RATE_THRESHOLD.dim)    return COLOR.amber;
  return COLOR.dimGray;
}

/** Pick the model-specific brand color from the model ID. */
function modelColor(modelId: string): string {
  if (modelId.includes('opus'))   return COLOR.violet;
  if (modelId.includes('sonnet')) return COLOR.amber;
  if (modelId.includes('haiku'))  return COLOR.cyan;
  return COLOR.teal; // fallback
}

// ---------------------------------------------------------------------------
// Separator
// ---------------------------------------------------------------------------

const SEP = ` ${COLOR.dimGray}\u2502${RESET} `; // " │ "

// ---------------------------------------------------------------------------
// Segment renderers
// ---------------------------------------------------------------------------

/**
 * Model name segment.
 *
 * Full:    "Opus 4"   (strip "Claude " prefix)
 * Compact: "O4"       (abbreviation)
 */
function renderModel(state: InputState, mode: LayoutMode): string {
  const id = state.model?.id ?? '';
  const displayName = state.model?.display_name ?? '';
  const color = modelColor(id);

  if (!displayName && !id) {
    // No data yet
    return `${COLOR.dimGray}--${RESET}`;
  }

  if (mode === 'full') {
    // Strip "Claude " prefix: "Claude Opus 4" -> "Opus 4"
    const short = displayName.replace(/^Claude\s+/i, '');
    return `${BOLD}${color}${short}${RESET}`;
  }

  // Compact / ultra: abbreviate
  const abbrev = abbreviateModel(displayName, id);
  return `${BOLD}${color}${abbrev}${RESET}`;
}

/**
 * Abbreviate a model name for compact display.
 *
 * "Claude Opus 4"     -> "O4"
 * "Claude Sonnet 4.5" -> "S4"
 * "Claude Haiku 3.5"  -> "H3"
 */
function abbreviateModel(displayName: string, modelId: string): string {
  // Try to extract from display name first
  const match = displayName.match(/(?:Claude\s+)?(\w)\w*\s+([\d]+)/i);
  if (match) {
    return `${match[1].toUpperCase()}${match[2]}`;
  }

  // Fall back to model ID: "claude-opus-4-..." -> "O4"
  const idMatch = modelId.match(/(opus|sonnet|haiku)[- ]?(\d)/i);
  if (idMatch) {
    return `${idMatch[1][0].toUpperCase()}${idMatch[2]}`;
  }

  return '??';
}

/**
 * Context window segment.
 *
 * Full:    "Ctx ▓▓▓▓▓▓▓▓░░ 78%"
 * Compact: "▓▓▓▓░░ 78%"          (6-char bar, no label)
 * Ultra:   "78%"                   (number only)
 */
function renderContext(state: InputState, mode: LayoutMode): string {
  const pct = state.context_window?.used_percentage;
  const hasData = pct != null && !isNaN(pct);
  const color = hasData ? ctxColor(pct!) : COLOR.dimGray;

  if (mode === 'ultra') {
    const pctStr = hasData ? `${Math.round(pct!)}%` : '--%';
    return `${color}${pctStr}${RESET}`;
  }

  const barLen = mode === 'full' ? 10 : 6;
  const filled = hasData ? Math.round((pct! / 100) * barLen) : 0;
  const empty = barLen - filled;

  const bar = `${color}${'▓'.repeat(filled)}${'░'.repeat(empty)}${RESET}`;
  const pctStr = hasData ? `${color}${Math.round(pct!)}%${RESET}` : `${COLOR.dimGray}--%${RESET}`;

  if (mode === 'full') {
    return `Ctx ${bar} ${pctStr}`;
  }

  // Compact
  return `${bar} ${pctStr}`;
}

/**
 * Session cost segment.
 *
 * Always: "$X.XX" (or "$X.Xk" above $999).
 */
function renderCost(derived: DerivedState): string {
  const total = derived.cost?.totalCost ?? 0;
  const formatted = formatCost(total);
  return `${COLOR.teal}${formatted}${RESET}`;
}

function formatCost(usd: number): string {
  if (usd >= 1000) {
    return `$${(usd / 1000).toFixed(1)}k`;
  }
  return `$${usd.toFixed(2)}`;
}

/**
 * Rate limits segment.
 *
 * Full:    "5h:45% 7d:12%"
 * Compact: "45%/12%"
 *
 * Each window is independently colored.
 */
function renderRate(state: InputState, mode: LayoutMode): string {
  const fiveH = state.rate_limits?.five_hour;
  const sevenD = state.rate_limits?.seven_day;

  const fhPct = fiveH?.used_percentage;
  const sdPct = sevenD?.used_percentage;

  const fhHasData = fhPct != null && !isNaN(fhPct);
  const sdHasData = sdPct != null && !isNaN(sdPct);

  const fhColor = fhHasData ? rateColor(fhPct!) : COLOR.dimGray;
  const sdColor = sdHasData ? rateColor(sdPct!) : COLOR.dimGray;

  const fhStr = fhHasData ? `${Math.round(fhPct!)}%` : '--%';
  const sdStr = sdHasData ? `${Math.round(sdPct!)}%` : '--%';

  if (mode === 'full') {
    let result = `5h:${fhColor}${fhStr}${RESET} 7d:${sdColor}${sdStr}${RESET}`;

    // Show countdown to reset if >80%
    if (fhHasData && fhPct! > 80 && fiveH?.resets_at) {
      const countdown = formatCountdown(fiveH.resets_at);
      if (countdown) {
        result += ` ${COLOR.dimGray}${countdown}${RESET}`;
      }
    }

    return result;
  }

  // Compact / ultra: "45%/12%"
  return `${fhColor}${fhStr}${RESET}/${sdColor}${sdStr}${RESET}`;
}

/**
 * Format a countdown string from an ISO 8601 reset time.
 * Returns e.g. "(2h14m)" or null if the time is in the past.
 */
function formatCountdown(isoTime: string): string | null {
  try {
    const resetAt = new Date(isoTime).getTime();
    const now = Date.now();
    const diffMs = resetAt - now;
    if (diffMs <= 0) return null;

    const totalMinutes = Math.ceil(diffMs / 60_000);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;

    if (hours > 0) {
      return `(${hours}h${minutes.toString().padStart(2, '0')}m)`;
    }
    return `(${minutes}m)`;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Render the metrics bar as a single ANSI-formatted string.
 *
 * The returned string contains no trailing newline -- Claude Code's statusLine
 * mechanism manages display.
 *
 * @param state       Current InputState from Claude Code's stdin JSON.
 * @param derived     Current DerivedState (cost, thinking, bypass, etc.).
 * @param termWidth   Terminal width in columns.  Falls back to 80 if <= 0.
 * @returns           ANSI-colored string for stdout.
 */
export function renderMetricsBar(
  state: InputState,
  derived: DerivedState,
  termWidth: number,
): string {
  const width = termWidth > 0 ? termWidth : 80;
  const mode = layoutMode(width);

  const segments = [
    renderModel(state, mode),
    renderContext(state, mode),
    renderCost(derived),
    renderRate(state, mode),
  ];

  return segments.join(SEP);
}
