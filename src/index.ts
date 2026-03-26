/**
 * claude-pet — Main process loop.
 *
 * This is the entry point that Claude Code invokes as a statusLine command.
 * It reads JSON from stdin, computes state, and outputs:
 *   - stdout: ANSI metrics bar text (for Claude Code's status display)
 *   - TTY fd: Kitty graphics protocol (animated pet sprite)
 *
 * Two timers drive the loop:
 *   - Animation timer (200ms): composites sprites, renders via Kitty
 *   - State eval timer (1000ms): parses transcript, updates derived state
 *
 * If no TTY is available, runs in metrics-only mode (no pet rendering).
 */

import * as fs from 'node:fs';
import * as readline from 'node:readline';
import * as path from 'node:path';
import * as os from 'node:os';

// Debug log to file (since stderr may not be visible from Claude Code's statusLine)
const DEBUG_LOG = path.join(os.homedir(), '.claude', 'plugins', 'claude-pet', 'debug.log');
function debugLog(msg: string): void {
  try {
    fs.appendFileSync(DEBUG_LOG, `[${new Date().toISOString()}] ${msg}\n`);
  } catch { /* ignore */ }
}
import type {
  InputState,
  DerivedState,
  PetState,
  RateLimitSeverity,
} from './types.js';
import { renderMetricsBar } from './renderer/metrics-bar.js';
import { calculateCost } from './state/cost-calculator.js';
import { detectBypassMode } from './state/bypass-detector.js';
import { updateThinkingState } from './state/thinking-tracker.js';
import { openTTYChannel, type TTYChannel } from './tty.js';
import { KittyRenderer } from './renderer/kitty.js';
import { compositeLayers } from './renderer/compositor.js';
import {
  calculateGroundRow,
  calculateHomeCol,
  spriteTopRow,
  interpolatePosition,
  getTerminalSize,
  onTerminalResize,
} from './renderer/position.js';
import { loadSpriteLayers, selectLayerKeys, layerCacheKey } from './sprites/loader.js';
import { parseTranscript } from './transcript/parser.js';
import { initConfig, getConfig, stopConfigWatcher } from './config/index.js';
import { evaluatePetState, defaultPetState, resetAnimationState } from './state/pet-state.js';
import type { ThinkingState } from './types.js';

// ---------------------------------------------------------------------------
// Process state
// ---------------------------------------------------------------------------

let running = true;
let inputState: InputState = createDefaultInputState();
let derivedState: DerivedState = createDefaultDerivedState();
let petState: PetState;
let thinkingState: ThinkingState = {
  isThinking: false,
  durationMs: 0,
  startedAt: null,
  stage: 'none',
};

let ttyChannel: TTYChannel | null = null;
let kittyRenderer: KittyRenderer | null = null;
let animationTimer: ReturnType<typeof setInterval> | null = null;
let stateEvalTimer: ReturnType<typeof setInterval> | null = null;
let cleanupResize: (() => void) | null = null;

// Dirty-flag tracking: skip Kitty writes when the frame is identical
let lastRenderedFrameKey = '';
let lastRenderedRow = -1;
let lastRenderedCol = -1;

// Assets directory — resolved relative to __dirname with multiple fallbacks:
//   1. tsx dev:    __dirname = <project>/src/        -> ../assets
//   2. compiled:   __dirname = <project>/dist/src/   -> ../../assets
//   3. global npm: __dirname = <global>/lib/node_modules/claude-pet/dist/src/ -> ../../assets
//   4. monorepo:   __dirname = <root>/packages/claude-pet/dist/src/ -> ../../assets
const assetsDir = ((): string => {
  const candidates = [
    path.resolve(__dirname, '..', 'assets'),         // tsx dev
    path.resolve(__dirname, '..', '..', 'assets'),   // compiled dist / global npm
    path.resolve(__dirname, '..', '..', '..', 'assets'), // deeper nesting
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  // Final fallback: best guess (the compiled dist case is most common)
  return path.resolve(__dirname, '..', '..', 'assets');
})();

// ---------------------------------------------------------------------------
// Default state factories
// ---------------------------------------------------------------------------

function createDefaultInputState(): InputState {
  return {
    model: { display_name: '', id: '' },
    context_window: {
      size: 0,
      current_usage: {
        input_tokens: 0,
        output_tokens: 0,
        cache_creation_tokens: 0,
        cache_read_tokens: 0,
      },
      used_percentage: 0,
    },
    rate_limits: {
      five_hour: { used_percentage: 0, resets_at: '' },
      seven_day: { used_percentage: 0, resets_at: '' },
    },
    transcript_path: '',
    cwd: '',
    _updated_at: 0,
  };
}

function createDefaultDerivedState(): DerivedState {
  return {
    cost: {
      inputCost: 0,
      outputCost: 0,
      cacheReadCost: 0,
      cacheWriteCost: 0,
      totalCost: 0,
    },
    thinking: {
      isThinking: false,
      durationMs: 0,
      startedAt: null,
      stage: 'none',
    },
    activity: {
      current_tool: null,
      is_agent_turn: false,
      last_tool_result: null,
      is_idle: true,
    },
    bypass_mode: false,
    rate_limit_severity: 'none',
  };
}

// ---------------------------------------------------------------------------
// Stdin JSON parsing
// ---------------------------------------------------------------------------

function parseStdinLine(line: string): void {
  try {
    const json = JSON.parse(line);

    // Merge onto existing state (don't erase fields missing in this update)
    if (json.model) {
      inputState.model = {
        display_name: json.model.display_name ?? inputState.model.display_name,
        id: json.model.id ?? inputState.model.id,
      };
    }

    if (json.context_window) {
      const rawUsage = json.context_window.current_usage;
      const usage = rawUsage
        ? {
            input_tokens: rawUsage.input_tokens ?? 0,
            output_tokens: rawUsage.output_tokens ?? 0,
            // Map Claude Code's field names to our internal names
            cache_creation_tokens: rawUsage.cache_creation_input_tokens ?? rawUsage.cache_creation_tokens ?? 0,
            cache_read_tokens: rawUsage.cache_read_input_tokens ?? rawUsage.cache_read_tokens ?? 0,
          }
        : inputState.context_window.current_usage;

      inputState.context_window = {
        size: json.context_window.context_window_size ?? json.context_window.size ?? inputState.context_window.size,
        current_usage: usage,
        used_percentage: json.context_window.used_percentage ?? inputState.context_window.used_percentage,
      };
    }

    if (json.rate_limits) {
      if (json.rate_limits.five_hour) {
        inputState.rate_limits.five_hour = {
          used_percentage: json.rate_limits.five_hour.used_percentage ?? inputState.rate_limits.five_hour.used_percentage,
          resets_at: json.rate_limits.five_hour.resets_at ?? inputState.rate_limits.five_hour.resets_at,
        };
      }
      if (json.rate_limits.seven_day) {
        inputState.rate_limits.seven_day = {
          used_percentage: json.rate_limits.seven_day.used_percentage ?? inputState.rate_limits.seven_day.used_percentage,
          resets_at: json.rate_limits.seven_day.resets_at ?? inputState.rate_limits.seven_day.resets_at,
        };
      }
    }

    if (json.transcript_path) {
      inputState.transcript_path = json.transcript_path;
    }
    if (json.cwd) {
      inputState.cwd = json.cwd;
    }

    inputState._updated_at = Date.now();

    // Immediately update derived state and re-render everything
    updateDerivedState();

    // Evaluate pet state machine
    const { cols, rows } = getTerminalSize();
    petState = evaluatePetState(petState, inputState, derivedState, cols, rows);

    // Render metrics bar (stdout) and pet (TTY) immediately
    // Claude Code invokes statusLine as short-lived processes, so timers may not fire
    outputMetricsBar();
    renderAnimationFrame();
  } catch {
    // Invalid JSON — skip this line, keep previous state
  }
}

// ---------------------------------------------------------------------------
// Derived state computation
// ---------------------------------------------------------------------------

function updateDerivedState(): void {
  try {
    // Cost
    const cost = calculateCost(
      inputState.model.id,
      inputState.context_window.current_usage,
    );

    // Thinking
    thinkingState = updateThinkingState(
      inputState.transcript_path,
      thinkingState,
    );

    // Transcript activity
    const transcript = parseTranscript(inputState.transcript_path);

    // Bypass detection
    const bypassMode = detectBypassMode(inputState.transcript_path);

    // Rate limit severity
    const rateLimitSeverity = computeRateLimitSeverity(
      inputState.rate_limits.five_hour.used_percentage,
      inputState.rate_limits.seven_day.used_percentage,
    );

    derivedState = {
      cost,
      thinking: thinkingState,
      activity: {
        current_tool: transcript.currentTool,
        is_agent_turn: transcript.isAgentTurn,
        last_tool_result: transcript.lastToolResult,
        is_idle: transcript.isIdle,
      },
      bypass_mode: bypassMode,
      rate_limit_severity: rateLimitSeverity,
    };
  } catch {
    // Keep previous derived state on error
  }
}

function computeRateLimitSeverity(fiveHourPct: number, sevenDayPct: number): RateLimitSeverity {
  const maxPct = Math.max(fiveHourPct, sevenDayPct);
  if (maxPct >= 90) return 'critical';
  if (maxPct >= 70) return 'warning';
  return 'none';
}

// ---------------------------------------------------------------------------
// Metrics bar output (stdout only)
// ---------------------------------------------------------------------------

function outputMetricsBar(): void {
  try {
    const config = getConfig();
    if (!config.metricsEnabled) return;

    const { cols } = getTerminalSize();
    const bar = renderMetricsBar(inputState, derivedState, cols);
    process.stdout.write(bar + '\n');
  } catch {
    // Metrics output failure — swallow
  }
}

// ---------------------------------------------------------------------------
// Animation frame (TTY only)
// ---------------------------------------------------------------------------

let animFrameCount = 0;
function renderAnimationFrame(): void {
  if (!running || !ttyChannel || !kittyRenderer) return;

  try {
    const config = getConfig();
    if (!config.petEnabled) return;

    // Log first few animation frames for debugging
    if (animFrameCount < 5) {
      debugLog(`Animation frame ${animFrameCount}, pos=(${petState.position.x},${petState.position.y}), state=${petState.state}, ttyPath=${ttyChannel?.devicePath}, ttyFd=${ttyChannel?.fd}`);
    }
    animFrameCount++;

    const { cols, rows } = getTerminalSize();

    // Hide pet in very small terminals
    if (cols < 80 || rows < 24) return;

    // Interpolate position toward target
    const speed = 2 * config.animationSpeed;
    const newPos = interpolatePosition(
      petState.position,
      petState.target_position,
      speed,
    );
    petState.position = newPos;

    // Determine sprite placement row
    const groundRow = calculateGroundRow(rows, config.groundOffset);
    const petRowOnScreen = spriteTopRow(
      petState.locomotion === 'flying' ? petState.position.y : groundRow,
      4, // ~4 rows tall at 64px
    );

    const col = petState.position.x;

    // DEBUG: bypass compositor, generate a fresh visible test PNG directly
    const { PNG: DebugPNG } = require('pngjs');
    const testPng = new DebugPNG({ width: 32, height: 32 });
    for (let py = 0; py < 32; py++) {
      for (let px = 0; px < 32; px++) {
        const idx = (py * 32 + px) * 4;
        testPng.data[idx] = 0x8B;     // R - purple
        testPng.data[idx + 1] = 0x5C; // G
        testPng.data[idx + 2] = 0xF6; // B
        testPng.data[idx + 3] = 255;  // A - fully opaque
      }
    }
    const compositedPng = DebugPNG.sync.write(testPng);

    debugLog(`Render: DIRECT TEST PNG, pngSize=${compositedPng?.length ?? 'null'}, row=${petRowOnScreen}, col=${col}`);

    if (!compositedPng || compositedPng.length === 0) {
      debugLog('ERROR: compositedPng is empty or null');
      return;
    }

    // Render via Kitty graphics
    kittyRenderer.renderFrame(compositedPng, petRowOnScreen, col);

    lastRenderedRow = petRowOnScreen;
    lastRenderedCol = col;
  } catch {
    // Animation frame failure — swallow to prevent crash
  }
}

// ---------------------------------------------------------------------------
// State evaluation tick
// ---------------------------------------------------------------------------

function stateEvalTick(): void {
  if (!running) return;

  try {
    const { cols, rows } = getTerminalSize();

    // Update derived state
    updateDerivedState();

    // Evaluate pet state machine
    petState = evaluatePetState(petState, inputState, derivedState, cols, rows);

    // Output metrics bar
    outputMetricsBar();
  } catch {
    // State eval failure — swallow
  }
}

// ---------------------------------------------------------------------------
// Shutdown
// ---------------------------------------------------------------------------

let shutdownCalled = false;

function shutdown(): void {
  if (shutdownCalled) return;
  shutdownCalled = true;
  running = false;

  // Clear timers
  if (animationTimer) {
    clearInterval(animationTimer);
    animationTimer = null;
  }
  if (stateEvalTimer) {
    clearInterval(stateEvalTimer);
    stateEvalTimer = null;
  }

  // Remove resize listener
  if (cleanupResize) {
    cleanupResize();
    cleanupResize = null;
  }

  // Stop config watcher
  stopConfigWatcher();

  // Clean up Kitty images
  if (kittyRenderer) {
    try {
      kittyRenderer.cleanup();
    } catch {
      // Cleanup failure — best effort
    }
  }

  // Close TTY
  if (ttyChannel) {
    try {
      ttyChannel.close();
    } catch {
      // Already closed
    }
    ttyChannel = null;
  }

  process.exit(0);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main(): void {
  // Load config
  initConfig();

  // Get initial terminal size
  const { cols, rows } = getTerminalSize();

  // Initialize pet state
  petState = defaultPetState(cols, rows);

  // Discover TTY for Kitty graphics
  debugLog('Starting TTY discovery...');
  debugLog(`PID=${process.pid}, PPID=${process.ppid}`);
  try {
    ttyChannel = openTTYChannel();
    if (ttyChannel) {
      kittyRenderer = new KittyRenderer(ttyChannel);
      debugLog(`TTY found: ${ttyChannel.devicePath}, fd=${ttyChannel.fd}`);
    } else {
      debugLog('TTY discovery returned null');
    }
  } catch (err) {
    ttyChannel = null;
    kittyRenderer = null;
    debugLog(`TTY discovery error: ${err}`);
  }

  const graphicsMode = ttyChannel !== null;

  if (!graphicsMode) {
    debugLog('Running in metrics-only mode (no pet)');
  } else {
    debugLog('Graphics mode enabled - pet will render');
  }

  // Listen for terminal resize
  cleanupResize = onTerminalResize((size) => {
    try {
      const homeX = calculateHomeCol(size.cols);
      const groundRow = calculateGroundRow(size.rows, getConfig().groundOffset);
      petState.target_position = { x: homeX, y: groundRow };
      resetAnimationState();
    } catch {
      // Resize handling failure — swallow
    }
  });

  // Read stdin line-by-line (Claude Code pipes JSON)
  const rl = readline.createInterface({
    input: process.stdin,
    terminal: false,
  });

  rl.on('line', (line) => {
    if (!running) return;
    parseStdinLine(line);
  });

  rl.on('close', () => {
    shutdown();
  });

  // Start timers
  if (graphicsMode) {
    animationTimer = setInterval(renderAnimationFrame, 200);
    animationTimer.unref();
  }

  stateEvalTimer = setInterval(stateEvalTick, 1000);
  stateEvalTimer.unref();

  // Output initial metrics bar
  outputMetricsBar();

  // Graceful shutdown handlers
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('SIGHUP', shutdown);
  process.on('uncaughtException', (err) => {
    process.stderr.write(`[claude-pet] Uncaught exception: ${err.message}\n`);
    shutdown();
  });
  process.on('unhandledRejection', (reason) => {
    process.stderr.write(`[claude-pet] Unhandled rejection: ${reason}\n`);
  });
}

// ---------------------------------------------------------------------------
// Entry
// ---------------------------------------------------------------------------

main();
