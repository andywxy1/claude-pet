# Contributing to claude-pet

Thanks for your interest in contributing. This guide covers development setup, project structure, and the process for submitting changes.

## Development Setup

```bash
git clone https://github.com/your-org/claude-pet.git
cd claude-pet
npm install
```

Run in development mode (auto-recompiles TypeScript):

```bash
npm run dev
```

Set up claude-pet to point to your local development build:

```bash
npm run setup
```

This writes a `statusLine` entry in `~/.claude/settings.json` that points to your local source via `tsx`. Restart Claude Code to pick up changes.

### Build and Typecheck

```bash
npm run build        # Compile TypeScript to dist/
npm run typecheck    # Type-check without emitting files
```

## Project Structure

```
claude-pet/
  bin/
    claude-pet.ts          CLI entry point (setup, uninstall, help)
  src/
    index.ts               Main process: stdin parser, render loop, lifecycle
    types.ts               Shared TypeScript interfaces
    constants.ts           Magic numbers, timing values, color codes
    tty.ts                 Direct /dev/tty access for Kitty graphics output
    config/
      index.ts             Config loader, file watcher, defaults
    renderer/
      kitty.ts             Kitty graphics protocol encoder
      compositor.ts        Sprite layer compositor (combines PNGs into frames)
      metrics-bar.ts       Status line text formatting and color coding
      position.ts          Pet positioning and terminal geometry
    sprites/
      loader.ts            PNG sprite loading and layer assembly
    state/
      pet-state.ts         Pet state machine (idle, thinking, celebrating, etc.)
      expression-engine.ts Random idle expression selection and timing
      thinking-tracker.ts  Thinking duration tracking and stage transitions
      bypass-detector.ts   Bypass-permission mode detection for red eyes
      cost-calculator.ts   Token counting and cost estimation
    transcript/
      parser.ts            Claude Code transcript JSONL parser
      transcript-cache.ts  Transcript file discovery and caching
  assets/                  Sprite PNG files (when created)
  test-manual.sh           Manual integration test script
```

## How to Add a New Pet State

1. **Define the state** in `src/types.ts`. Add a new entry to the `PetState` type or enum.

2. **Add transition logic** in `src/state/pet-state.ts`. Define when the pet enters and exits this state, and what triggers the transition.

3. **Create sprite assets** for the state (see "How to Create Sprites" below). You need at minimum a body layer and an eyes layer.

4. **Register the animation** in `src/state/expression-engine.ts` if the state includes idle sub-expressions, or in `src/state/thinking-tracker.ts` if it is a thinking-duration stage.

5. **Update the compositor** in `src/renderer/compositor.ts` if the new state requires a different layer composition order or special rendering logic.

6. **Test manually** using the manual test script (see "Testing" below).

## How to Create Sprites

Sprites are PNG files composed from multiple layers at render time. Each creature (Opus, Sonnet, Haiku) has its own set of layer assets.

### Layer System

| Layer | Purpose | Examples |
|-------|---------|----------|
| `body` | Base creature shape and color | Standing, sitting, walking frame 1, walking frame 2 |
| `eyes` | Eye state | Open, closed, half-closed, red (bypass mode) |
| `expression` | Mouth and face | Neutral, happy, worried, sweating |
| `locomotion` | Movement overlays | Walk cycle frames, flying, bouncing |
| `wings` | Optional flight | Wings up, wings down, wings folded |

### Creating Assets

1. **Use Aseprite** (recommended) or any pixel art editor that exports PNG with transparency.

2. **Canvas size** should match existing sprites. All layers for a given creature share the same canvas dimensions so they align when composited.

3. **File naming** follows the pattern: `{creature}-{layer}-{variant}.png`. For example: `sonnet-body-standing.png`, `sonnet-eyes-open.png`, `sonnet-expression-happy.png`.

4. **Transparency** is required. Layers are composited with alpha blending -- use a transparent background for everything except the body base.

5. **Color palette** should follow the brand guide. Opus uses Deep Violet (#8787D7), Sonnet uses Warm Amber (#D7AF5F), Haiku uses Soft Cyan (#87D7D7).

6. Place finished assets in the `assets/` directory and update `src/sprites/loader.ts` to load them.

## Testing

There are no automated tests yet. Use the manual integration test:

```bash
npm run test:manual
```

This runs `test-manual.sh`, which exercises the claude-pet process with simulated stdin JSON payloads and verifies terminal output.

When testing manually:

- Use a Kitty-protocol terminal (Ghostty, Kitty, or WezTerm) to see the pet overlay.
- Watch for rendering artifacts, sprite misalignment, and metrics bar formatting at different terminal widths.
- Test config changes by editing `~/.claude/plugins/claude-pet/config.json` while the process is running -- changes should apply without restart.

## Pull Request Guidelines

1. **One concern per PR.** Do not mix a new feature with a refactor or a bug fix.

2. **Describe what and why.** The PR description should explain what the change does and why it is needed. Link to an issue if one exists.

3. **TypeScript strict mode.** The project uses strict TypeScript. Run `npm run typecheck` before submitting -- type errors will block merge.

4. **Never crash.** claude-pet runs as a subprocess of Claude Code. An unhandled exception kills the status line for the user's entire session. Wrap external I/O in try/catch. Fail silently with sensible defaults rather than throwing.

5. **Test on a real terminal.** Automated tests for terminal rendering are unreliable. Verify your changes visually in at least one Kitty-protocol terminal.

6. **Keep the metrics bar stable.** Flickering, misaligned columns, or emoji-width bugs in the metrics bar are high-severity issues. Test at multiple terminal widths (80, 120, 200+ columns).

## Code Style

- TypeScript with strict mode enabled.
- Use `node:` protocol for Node.js built-in imports (`import * as fs from 'node:fs'`).
- Prefer explicit types over `any`. Use `unknown` and narrow with type guards when the type is genuinely uncertain.
- Keep functions small. If a function needs a comment explaining what a block does, that block should be its own function.
- Error handling: catch, log if useful, fall back to defaults. Never let an exception propagate to the top level.
