/**
 * Animation state machine for claude-pet.
 *
 * Manages the PetState lifecycle:  Idle -> Thinking -> TaskComplete -> ...
 * Integrates with the expression engine and thinking tracker to produce
 * the final PetState that drives rendering.
 *
 * States: idle, thinking, complete, rate_limited, error
 * Locomotion: standing, walking, flying, landing
 */

import type {
  PetState,
  PetStateEnum,
  DerivedState,
  InputState,
  Expression,
} from '../types.js';
import {
  updateExpression,
  initialExpressionState,
  rollIdleBehavior,
  randomIdleInterval,
  type IdleBehavior,
} from './expression-engine.js';
import type { ExpressionState } from '../types.js';

// ---------------------------------------------------------------------------
// Body variant mapping
// ---------------------------------------------------------------------------

function bodyVariantFromModelId(modelId: string): 'opus' | 'sonnet' | 'haiku' {
  if (modelId.includes('opus')) return 'opus';
  if (modelId.includes('haiku')) return 'haiku';
  return 'sonnet'; // default
}

// ---------------------------------------------------------------------------
// Internal animation state (not exported — PetState is the public output)
// ---------------------------------------------------------------------------

interface AnimationInternal {
  expressionState: ExpressionState;
  idleBehavior: IdleBehavior;
  idleNextChangeAt: number;
  walkTarget: number | null;        // target x for walk, null if not walking
  locomotionFrame: number;
  locomotionFrameAccum: number;     // ms since last frame advance
  lastStateEvalAt: number;
  completeCooldownUntil: number;    // timestamp until which "complete" persists
}

let internal: AnimationInternal = {
  expressionState: initialExpressionState(),
  idleBehavior: 'neutral',
  idleNextChangeAt: Date.now() + randomIdleInterval(),
  walkTarget: null,
  locomotionFrame: 0,
  locomotionFrameAccum: 0,
  lastStateEvalAt: Date.now(),
  completeCooldownUntil: 0,
};

// ---------------------------------------------------------------------------
// Default PetState
// ---------------------------------------------------------------------------

export function defaultPetState(termCols: number, termRows: number): PetState {
  const homeX = Math.round(termCols * 0.65);
  const groundRow = Math.max(1, termRows - 4);

  return {
    state: 'idle',
    locomotion: 'standing',
    expression: 'neutral',
    eye_mode: 'normal',
    position: { x: homeX, y: groundRow },
    target_position: { x: homeX, y: groundRow },
    frame_index: 0,
    facing: 'right',
    body_variant: 'sonnet',
  };
}

// ---------------------------------------------------------------------------
// State determination from DerivedState
// ---------------------------------------------------------------------------

function determinePetStateEnum(
  derived: DerivedState,
  prev: PetStateEnum,
): PetStateEnum {
  // Rate limited takes priority
  if (derived.rate_limit_severity === 'critical') return 'rate_limited';

  // Error from tool result
  if (derived.activity.last_tool_result === 'error') return 'error';

  // Thinking
  if (derived.thinking.isThinking && !derived.activity.is_idle) return 'thinking';

  // Task just completed (transition from thinking -> idle)
  if (prev === 'thinking' && derived.activity.is_idle) return 'complete';

  // Stay in complete briefly
  if (prev === 'complete' && internal.completeCooldownUntil > Date.now()) return 'complete';

  return 'idle';
}

// ---------------------------------------------------------------------------
// Locomotion determination
// ---------------------------------------------------------------------------

function determineLocomotion(
  petEnum: PetStateEnum,
  idleBehavior: IdleBehavior,
  current: PetState,
): 'standing' | 'walking' | 'flying' | 'landing' {
  // If we have a walk target and haven't arrived
  if (internal.walkTarget !== null) {
    const dist = Math.abs(current.position.x - internal.walkTarget);
    if (dist > 1) return 'walking';
    // Arrived
    internal.walkTarget = null;
  }

  // Landing sequence: if we were flying and now idle
  if (current.locomotion === 'flying' && petEnum === 'idle') return 'landing';

  // Landing completes after a few frames
  if (current.locomotion === 'landing') {
    if (internal.locomotionFrame >= 1) return 'standing';
    return 'landing';
  }

  // Idle walk behavior
  if (petEnum === 'idle' && idleBehavior === 'walk') return 'walking';

  // Rate limited: flying away
  if (petEnum === 'rate_limited') return 'flying';

  return 'standing';
}

// ---------------------------------------------------------------------------
// Frame count per locomotion
// ---------------------------------------------------------------------------

const LOCO_FRAMES: Record<string, number> = {
  standing: 2,
  walking: 4,
  flying: 3,
  landing: 2,
};

const LOCO_FRAME_MS: Record<string, number> = {
  standing: 500,   // 2 fps
  walking: 167,    // 6 fps
  flying: 200,     // 5 fps
  landing: 250,    // 4 fps
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Reset the internal animation state.  Call on startup or TTY resize.
 */
export function resetAnimationState(): void {
  internal = {
    expressionState: initialExpressionState(),
    idleBehavior: 'neutral',
    idleNextChangeAt: Date.now() + randomIdleInterval(),
    walkTarget: null,
    locomotionFrame: 0,
    locomotionFrameAccum: 0,
    lastStateEvalAt: Date.now(),
    completeCooldownUntil: 0,
  };
}

/**
 * Evaluate the pet state machine.  Called on the 1000ms state eval timer.
 *
 * @param prev       Previous PetState.
 * @param input      Current InputState (for model ID).
 * @param derived    Current DerivedState.
 * @param termCols   Terminal columns.
 * @param termRows   Terminal rows.
 * @returns          Updated PetState.
 */
export function evaluatePetState(
  prev: PetState,
  input: InputState,
  derived: DerivedState,
  termCols: number,
  termRows: number,
): PetState {
  const now = Date.now();
  const deltaMs = now - internal.lastStateEvalAt;
  internal.lastStateEvalAt = now;

  // --- Determine high-level state ---
  const newStateEnum = determinePetStateEnum(derived, prev.state);

  // Track complete cooldown
  if (newStateEnum === 'complete' && prev.state !== 'complete') {
    internal.completeCooldownUntil = now + 3000; // Show "complete" for 3s
  }

  // --- Idle behavior randomization ---
  if (newStateEnum === 'idle' && now >= internal.idleNextChangeAt) {
    const roll = rollIdleBehavior();
    internal.idleBehavior = roll.behavior;
    internal.idleNextChangeAt = now + randomIdleInterval();

    // If walk, pick a random nearby target
    if (roll.behavior === 'walk') {
      const homeX = Math.round(termCols * 0.65);
      const offset = Math.round((Math.random() - 0.5) * 20);
      internal.walkTarget = Math.max(2, Math.min(termCols - 10, homeX + offset));
    }
  }

  // Reset idle behavior when not idle
  if (newStateEnum !== 'idle') {
    internal.idleBehavior = 'neutral';
    internal.walkTarget = null;
  }

  // --- Expression ---
  internal.expressionState = updateExpression(
    newStateEnum,
    derived.thinking.stage,
    internal.expressionState,
    deltaMs,
  );

  // During a transition, cross-fade by selecting the expression based on
  // progress: first half shows current, second half shows next.
  // When no transition is active (next === null), just show current.
  let expression: Expression = internal.expressionState.next !== null
    ? (internal.expressionState.transitionProgress < 0.5
        ? internal.expressionState.current
        : internal.expressionState.next)
    : internal.expressionState.current;

  if (newStateEnum === 'idle') {
    const roll = IDLE_EXPRESSION_MAP[internal.idleBehavior];
    if (roll && roll !== 'neutral') {
      expression = roll;
    }
  }

  // --- Eye mode ---
  const eye_mode = derived.bypass_mode ? 'red' : 'normal';

  // --- Body variant ---
  const body_variant = bodyVariantFromModelId(input.model?.id ?? '');

  // --- Locomotion ---
  const locomotion = determineLocomotion(newStateEnum, internal.idleBehavior, prev);

  // Advance locomotion frame
  internal.locomotionFrameAccum += deltaMs;
  const frameMs = LOCO_FRAME_MS[locomotion] ?? 500;
  if (internal.locomotionFrameAccum >= frameMs) {
    internal.locomotionFrameAccum -= frameMs;
    internal.locomotionFrame = (internal.locomotionFrame + 1) % (LOCO_FRAMES[locomotion] ?? 1);
  }

  // Reset frame when locomotion changes
  if (locomotion !== prev.locomotion) {
    internal.locomotionFrame = 0;
    internal.locomotionFrameAccum = 0;
  }

  // --- Position ---
  const homeX = Math.round(termCols * 0.65);
  const groundRow = Math.max(1, termRows - 4);

  let targetX = homeX;
  let targetY = groundRow;

  if (internal.walkTarget !== null) {
    targetX = internal.walkTarget;
  }

  if (locomotion === 'flying') {
    targetY = Math.max(1, Math.round(termRows * 0.3));
  }

  // --- Facing ---
  let facing = prev.facing;
  if (targetX > prev.position.x) facing = 'right';
  if (targetX < prev.position.x) facing = 'left';

  return {
    state: newStateEnum,
    locomotion,
    expression,
    eye_mode,
    position: { ...prev.position },  // actual position updated by animation timer
    target_position: { x: targetX, y: targetY },
    frame_index: internal.locomotionFrame,
    facing,
    body_variant,
  };
}

// ---------------------------------------------------------------------------
// Idle expression map
// ---------------------------------------------------------------------------

const IDLE_EXPRESSION_MAP: Partial<Record<IdleBehavior, Expression>> = {
  neutral: 'neutral',
  curious: 'curious',
  yawn: 'tired',
  walk: 'neutral',
  nap: 'sleepy',
};
