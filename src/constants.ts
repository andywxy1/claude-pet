/**
 * Shared constants for claude-pet.
 *
 * Pricing table, ANSI color codes, and display thresholds live here so they
 * are easy to update in one place.
 */

// ---------------------------------------------------------------------------
// Pricing — USD per 1 million tokens
// ---------------------------------------------------------------------------

export interface ModelPricing {
  input: number;
  output: number;
  cacheWrite: number;
  cacheRead: number;
}

/**
 * Pricing lookup keyed by model-ID prefix.  We match the longest prefix that
 * fits the incoming model ID (e.g. "claude-opus-4-6" matches before
 * "claude-opus-4").
 */
export const PRICING: Record<string, ModelPricing> = {
  'claude-opus-4-6':   { input: 15,   output: 75,   cacheWrite: 18.75, cacheRead: 1.5  },
  'claude-opus-4':     { input: 15,   output: 75,   cacheWrite: 18.75, cacheRead: 1.5  },
  'claude-sonnet-4-6': { input: 3,    output: 15,   cacheWrite: 3.75,  cacheRead: 0.30 },
  'claude-sonnet-4':   { input: 3,    output: 15,   cacheWrite: 3.75,  cacheRead: 0.30 },
  'claude-haiku-4-5':  { input: 0.80, output: 4,    cacheWrite: 1.0,   cacheRead: 0.08 },
  'claude-haiku-3':    { input: 0.25, output: 1.25, cacheWrite: 0.3,   cacheRead: 0.03 },
};

// ---------------------------------------------------------------------------
// ANSI 256-color escape helpers
// ---------------------------------------------------------------------------

function fg256(n: number): string {
  return `\x1b[38;5;${n}m`;
}

export const RESET = '\x1b[0m';
export const BOLD  = '\x1b[1m';
export const DIM   = '\x1b[2m';

// Brand palette — foreground ANSI 256 sequences
export const COLOR = {
  teal:      fg256(73),   // Arcane Teal — primary brand / cost
  violet:    fg256(104),  // Deep Violet — Opus
  amber:     fg256(179),  // Warm Amber — Sonnet / warning threshold
  cyan:      fg256(116),  // Soft Cyan — Haiku
  rose:      fg256(168),  // Signal Rose — alert / high threshold
  green:     fg256(108),  // Calm Green — success / low threshold
  dimGray:   fg256(242),  // Dim Gray — separators / healthy rate limits
  brightTxt: fg256(254),  // Bright text
  mediumTxt: fg256(248),  // Secondary text
  border:    fg256(239),  // Box drawing
} as const;

// ---------------------------------------------------------------------------
// Context bar thresholds (percentages)
// ---------------------------------------------------------------------------

export const CTX_THRESHOLD = {
  green:  70,  // 0–69 %
  yellow: 86,  // 70–85 %
  // 86–100 % → red
} as const;

// ---------------------------------------------------------------------------
// Rate limit thresholds
// ---------------------------------------------------------------------------

export const RATE_THRESHOLD = {
  dim:    70,  // 0–69 % → dim gray
  yellow: 86,  // 70–85 % → amber
  // 86–100 % → rose
} as const;

// ---------------------------------------------------------------------------
// Layout breakpoints (terminal column count)
// ---------------------------------------------------------------------------

export const LAYOUT = {
  fullWidth:    100,  // >= 100 cols → full format
  compactWidth: 80,   // 80–99 cols  → compact format
  // < 80 cols → ultra-compact
} as const;

// ---------------------------------------------------------------------------
// Thinking stage thresholds (milliseconds)
// ---------------------------------------------------------------------------

export const THINKING_STAGE_MS = {
  curious:  0,
  pacing:   10_000,
  sweating: 30_000,
  hard_hat: 60_000,
} as const;

// ---------------------------------------------------------------------------
// Expression transition timing
// ---------------------------------------------------------------------------

export const EXPRESSION = {
  crossFadeFrames: 5,       // Standard 5-frame cross-fade
  crossFadeFps: 6,          // At 6 fps → ~833 ms total
  sleepyFadeFrames: 8,      // Sleepy uses 8 frames
  sleepyFadeFps: 4,         // At 4 fps → 2 000 ms total
  idleMinIntervalMs: 5_000,
  idleMaxIntervalMs: 15_000,
} as const;
