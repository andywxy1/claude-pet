/**
 * Shared type definitions for claude-pet.
 *
 * These mirror the architecture spec's InputState, DerivedState, and PetState
 * interfaces. Other modules import from here to stay in sync.
 */

// ---------------------------------------------------------------------------
// InputState — parsed directly from Claude Code's stdin JSON
// ---------------------------------------------------------------------------

export interface TokenUsage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_tokens: number;
  cache_read_tokens: number;
}

export interface InputState {
  model: {
    display_name: string; // "Claude Opus 4", "Claude Sonnet 4.5"
    id: string;           // "claude-opus-4-20260301"
  };

  context_window: {
    size: number;
    current_usage: TokenUsage;
    used_percentage: number; // 0–100
  };

  rate_limits: {
    five_hour: {
      used_percentage: number;
      resets_at: string; // ISO 8601
    };
    seven_day: {
      used_percentage: number;
      resets_at: string;
    };
  };

  transcript_path: string;
  cwd: string;

  _updated_at: number; // Date.now() when parsed
}

// ---------------------------------------------------------------------------
// DerivedState — computed from InputState + external data
// ---------------------------------------------------------------------------

export interface CostBreakdown {
  inputCost: number;
  outputCost: number;
  cacheReadCost: number;
  cacheWriteCost: number;
  totalCost: number;
}

export type ThinkingStage = 'none' | 'curious' | 'pacing' | 'sweating' | 'hard_hat';

export interface ThinkingState {
  isThinking: boolean;
  durationMs: number;
  startedAt: number | null;
  stage: ThinkingStage;
}

export type RateLimitSeverity = 'none' | 'warning' | 'critical';

export interface DerivedState {
  cost: CostBreakdown;

  thinking: ThinkingState;

  activity: {
    current_tool: string | null;
    is_agent_turn: boolean;
    last_tool_result: 'success' | 'error' | null;
    is_idle: boolean;
  };

  bypass_mode: boolean;

  rate_limit_severity: RateLimitSeverity;
}

// ---------------------------------------------------------------------------
// PetState — animation state machine output
// ---------------------------------------------------------------------------

export type Expression =
  | 'neutral'
  | 'curious'
  | 'happy'
  | 'worried'
  | 'tired'
  | 'surprised'
  | 'determined'
  | 'strained'
  | 'sleepy';

export type PetStateEnum = 'idle' | 'thinking' | 'complete' | 'rate_limited' | 'error';

export interface ExpressionState {
  current: Expression;
  transitionProgress: number; // 0–1 for cross-fade
  next: Expression | null;
}

export interface PetState {
  state: PetStateEnum;
  locomotion: 'standing' | 'walking' | 'flying' | 'landing';
  expression: Expression;
  eye_mode: 'normal' | 'red';
  position: { x: number; y: number };
  target_position: { x: number; y: number };
  frame_index: number;
  facing: 'left' | 'right';
  body_variant: 'opus' | 'sonnet' | 'haiku';
}
