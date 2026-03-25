/**
 * Expression engine for claude-pet.
 *
 * Manages the pet's facial expression state, including cross-fade transitions,
 * idle randomisation, and the mapping from pet state + thinking stage to the
 * target expression.
 *
 * Key rules from the UI spec:
 *   - Standard transition: 5-frame cross-fade at 6 fps (~833 ms) through
 *     neutral midpoint.
 *   - "surprised" snaps in instantly (no fade-in), fades out normally.
 *   - "sleepy" uses an 8-frame fade-in at 4 fps (2 000 ms).
 *   - Transitions between two non-neutral expressions always pass through
 *     neutral, UNLESS they are in the same "family".
 *   - Families: {curious, determined, strained} and {tired, sleepy}.
 */

import type {
  Expression,
  ExpressionState,
  PetStateEnum,
  ThinkingStage,
} from '../types.js';
import { EXPRESSION } from '../constants.js';

// ---------------------------------------------------------------------------
// Expression families (transitions within a family skip neutral midpoint)
// ---------------------------------------------------------------------------

const FAMILIES: Expression[][] = [
  ['curious', 'determined', 'strained'],
  ['tired', 'sleepy'],
];

function sameFamily(a: Expression, b: Expression): boolean {
  for (const family of FAMILIES) {
    if (family.includes(a) && family.includes(b)) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Idle behaviour randomisation
// ---------------------------------------------------------------------------

export type IdleBehavior = 'neutral' | 'curious' | 'yawn' | 'walk' | 'nap';

const IDLE_WEIGHTS: Array<{ behavior: IdleBehavior; weight: number; expression: Expression }> = [
  { behavior: 'neutral', weight: 40, expression: 'neutral' },
  { behavior: 'curious', weight: 20, expression: 'curious' },
  { behavior: 'yawn',    weight: 15, expression: 'tired' },
  { behavior: 'walk',    weight: 15, expression: 'neutral' },
  { behavior: 'nap',     weight: 10, expression: 'sleepy' },
];

const TOTAL_WEIGHT = IDLE_WEIGHTS.reduce((sum, w) => sum + w.weight, 0);

/**
 * Roll a weighted-random idle behaviour.
 */
export function rollIdleBehavior(): { behavior: IdleBehavior; expression: Expression } {
  let roll = Math.random() * TOTAL_WEIGHT;
  for (const entry of IDLE_WEIGHTS) {
    roll -= entry.weight;
    if (roll <= 0) return { behavior: entry.behavior, expression: entry.expression };
  }
  // Fallback (should not happen)
  return { behavior: 'neutral', expression: 'neutral' };
}

/**
 * Generate a random idle interval in milliseconds.
 */
export function randomIdleInterval(): number {
  const { idleMinIntervalMs, idleMaxIntervalMs } = EXPRESSION;
  return idleMinIntervalMs + Math.random() * (idleMaxIntervalMs - idleMinIntervalMs);
}

// ---------------------------------------------------------------------------
// State-to-expression mapping
// ---------------------------------------------------------------------------

/**
 * Determine the target expression for the current pet state and thinking stage.
 * This is the "desired" expression before transitions are applied.
 */
export function targetExpressionForState(
  petState: PetStateEnum,
  thinkingStage: ThinkingStage,
): Expression {
  switch (petState) {
    case 'thinking':
      switch (thinkingStage) {
        case 'curious':  return 'curious';
        case 'pacing':   return 'determined';
        case 'sweating': return 'strained';
        case 'hard_hat': return 'determined'; // calm under the hard hat
        default:         return 'curious';
      }

    case 'complete':
      return 'happy';

    case 'rate_limited':
      return 'tired';

    case 'error':
      return 'surprised'; // initial snap; caller handles the surprised -> worried -> neutral sequence

    case 'idle':
    default:
      return 'neutral';
  }
}

// ---------------------------------------------------------------------------
// Transition logic
// ---------------------------------------------------------------------------

/**
 * Compute the duration (ms) of the transition, accounting for different fps
 * rates for sleepy vs standard.
 */
function transitionDurationMs(from: Expression, to: Expression): number {
  if (from === to) return 0;
  if (to === 'surprised') return 0;

  const fadeInMs =
    to === 'sleepy'
      ? (EXPRESSION.sleepyFadeFrames / EXPRESSION.sleepyFadeFps) * 1000
      : (EXPRESSION.crossFadeFrames / EXPRESSION.crossFadeFps) * 1000;

  if (sameFamily(from, to)) return fadeInMs;

  const fadeOutMs = (EXPRESSION.crossFadeFrames / EXPRESSION.crossFadeFps) * 1000;
  return fadeOutMs + fadeInMs;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Default (initial) expression state.
 */
export function initialExpressionState(): ExpressionState {
  return {
    current: 'neutral',
    transitionProgress: 1,
    next: null,
  };
}

/**
 * Advance the expression state by `deltaMs` milliseconds.
 *
 * This function is called on every state-evaluation tick (~1 000 ms) and
 * handles:
 *   1. Determining the target expression from petState + thinkingStage.
 *   2. If a transition is already in progress, advancing its progress.
 *   3. If the target changed, starting a new transition.
 *   4. Completing transitions and settling into the target.
 *
 * @param petState       Current pet state machine enum.
 * @param thinkingStage  Current thinking stage (from ThinkingState).
 * @param prev           Previous ExpressionState.
 * @param deltaMs        Time elapsed since last call, in ms.
 * @returns              Updated ExpressionState.
 */
export function updateExpression(
  petState: PetStateEnum,
  thinkingStage: string,
  prev: ExpressionState,
  deltaMs: number,
): ExpressionState {
  const target = targetExpressionForState(petState, thinkingStage as ThinkingStage);

  // ------------------------------------------------------------------
  // Case 1: A transition is in progress
  // ------------------------------------------------------------------
  if (prev.next !== null && prev.transitionProgress < 1) {
    const totalMs = transitionDurationMs(prev.current, prev.next);

    if (totalMs <= 0) {
      // Snap transition (e.g. surprised)
      return {
        current: prev.next,
        transitionProgress: 1,
        next: null,
      };
    }

    const newProgress = Math.min(1, prev.transitionProgress + deltaMs / totalMs);

    if (newProgress >= 1) {
      // Transition complete
      const settled: ExpressionState = {
        current: prev.next,
        transitionProgress: 1,
        next: null,
      };

      // If the target has already changed again, start a new transition
      if (target !== prev.next) {
        return startTransition(settled, target);
      }

      return settled;
    }

    // Still transitioning — but if target changed, we could retarget.
    // For simplicity (and to avoid jarring mid-fade retargets), we let
    // the current transition finish first, unless the new target is
    // "surprised" which always snaps.
    if (target === 'surprised' && prev.next !== 'surprised') {
      return {
        current: 'surprised',
        transitionProgress: 1,
        next: null,
      };
    }

    return {
      ...prev,
      transitionProgress: newProgress,
    };
  }

  // ------------------------------------------------------------------
  // Case 2: No transition in progress — check if we need a new one
  // ------------------------------------------------------------------
  if (target !== prev.current) {
    return startTransition(prev, target);
  }

  // Already showing the correct expression, fully settled
  return {
    current: prev.current,
    transitionProgress: 1,
    next: null,
  };
}

/**
 * Begin a new transition from the current settled state to a new target.
 */
function startTransition(settled: ExpressionState, target: Expression): ExpressionState {
  // Surprised always snaps
  if (target === 'surprised') {
    return {
      current: 'surprised',
      transitionProgress: 1,
      next: null,
    };
  }

  return {
    current: settled.current,
    transitionProgress: 0,
    next: target,
  };
}
