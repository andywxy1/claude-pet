# claude-pet

**A terminal companion for Claude Code.**

claude-pet is an animated pixel creature that lives in your terminal while you work with Claude Code. It reacts to what Claude is doing -- thinking, coding, hitting rate limits -- and displays a real-time metrics bar with cost, token usage, and context window consumption. Think Tamagotchi for your AI assistant.

> claude-pet is a community project and is not affiliated with, endorsed by, or officially connected to Anthropic, PBC. "Claude" is a trademark of Anthropic.

## Features

- **Animated pixel pet** that walks, thinks, celebrates, and sleeps on top of your terminal input
- **Model-specific creatures** -- distinct characters for Opus, Sonnet, and Haiku, each with their own personality
- **Real-time metrics bar** showing model name, token count, cost, context window usage, and rate limit status
- **Red eyes** when bypass-permission mode is active -- a visual safety indicator you cannot miss
- **Thinking stage animations** that change with duration (curious, focused, sweating, hard hat)
- **Kitty graphics protocol** rendering -- pixel-perfect sprite overlay with no text disruption
- **Composable sprite system** with layered body, eyes, expression, locomotion, and wing assets

## Requirements

- **Claude Code** installed and working
- **Kitty-protocol terminal**: Ghostty (recommended), Kitty, or WezTerm
- **Node.js** 18 or later

Non-Kitty terminals get the metrics bar but no pet overlay.

## Quick Start

```bash
npx claude-pet setup
```

Then use Claude Code as you normally would:

```bash
claude
```

The pet appears automatically. No changes to your Claude workflow.

## How It Works

claude-pet installs itself as a Claude Code [statusLine](https://docs.anthropic.com/en/docs/claude-code) command. Claude Code sends JSON status updates to claude-pet via stdin, and claude-pet returns formatted metrics text via stdout for display in the status line.

The pet sprite is rendered separately. claude-pet writes Kitty graphics protocol escape sequences directly to `/dev/tty`, bypassing Claude Code's output entirely. This means the pet overlay never interferes with Claude's text -- it floats above it as an independent image layer.

Claude Code runs unmodified. claude-pet is a read-only observer.

## Configuration

Config lives at `~/.claude/plugins/claude-pet/config.json`. claude-pet creates a default config on first run and watches the file for changes -- edits take effect immediately without restarting.

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `petEnabled` | `boolean` | `true` | Show the animated pet sprite |
| `metricsEnabled` | `boolean` | `true` | Show the metrics bar in the status line |
| `animationSpeed` | `number` | `1` | Animation speed multiplier (0.5 = half speed, 2 = double) |
| `groundOffset` | `number` | `4` | Number of rows from the terminal bottom where the pet walks |

Example:

```json
{
  "petEnabled": true,
  "metricsEnabled": true,
  "animationSpeed": 1,
  "groundOffset": 4
}
```

To temporarily hide the pet without uninstalling, set `petEnabled` to `false`.

## The Creatures

Each Claude model has its own creature with a distinct personality and animation set.

### Opus -- The Sage

Color: Deep Violet. The largest creature. Moves slowly and deliberately. Reads tiny books during idle time. Celebrates with a dignified nod. When thinking runs long, Opus enters a deep meditation pose before eventually pulling out blueprints and a hard hat.

### Sonnet -- The Companion

Color: Warm Amber. Medium-sized, balanced, and dependable. The creature you will see most often. Stretches, waves, and hums during idle time. Celebrates with a happy bounce. The everyday workhorse personality -- pleasant company for long coding sessions.

### Haiku -- The Spark

Color: Soft Cyan. The smallest and fastest creature. Darts, bounces, and does tiny flips when idle. Celebrates with an explosive spin. When rate-limited, Haiku goes completely still -- notable because it never sits still otherwise. Tiny `zzz` letters appear.

## Custom Sprites

Sprites live in the `assets/` directory as PNG files. The rendering system composes sprites from multiple layers at render time:

- **body** -- the base creature shape
- **eyes** -- eye state (open, closed, red)
- **expression** -- mouth and facial expression
- **locomotion** -- walk cycle, idle pose, sitting
- **wings** -- optional, used for flying to and from the input block

Layer PNGs are composed by the sprite loader (`src/sprites/loader.ts`) and passed to the Kitty graphics renderer (`src/renderer/kitty.ts`). To add a custom sprite set, create PNG assets following the naming conventions of the existing creatures and update the sprite loader to reference them.

## Pet States

The pet cycles through states based on Claude Code's activity:

| State | Trigger | What You See |
|-------|---------|-------------|
| **Idle** | Claude is waiting for input | Random expressions: yawning, stretching, looking at you |
| **Thinking (curious)** | 0-10 seconds of processing | Tilted head, raised eyebrow |
| **Thinking (focused)** | 10-30 seconds | Typing at a tiny desk or deep concentration |
| **Thinking (sweating)** | 30-60 seconds | Pacing, sweat drops |
| **Thinking (hard hat)** | 60+ seconds | Construction gear, blueprints |
| **Celebration** | Claude finishes a task | Model-specific celebration animation |
| **Rate limit fatigue** | Approaching rate limits | Slowing down, sitting, visible tiredness |
| **Red eyes** | Bypass-permission mode active | Eyes turn Signal Rose with pulsing animation |
| **Flying** | Pet repositioning | Sprouts wings, flies to new location |

## Metrics Bar

The status line metrics bar displays:

- **Model name** -- color-coded by model (violet for Opus, amber for Sonnet, cyan for Haiku)
- **Token count** -- running total for the session, formatted as `12.4k` or `1.2M`
- **Cost** -- running dollar total, formatted as `$0.42` or `$1.2k`
- **Context window** -- visual progress bar with color coding: green when low, amber when medium, rose when near full
- **Rate limit status** -- fraction of capacity (`42/60`), rose when approaching limits

## Uninstall

```bash
npx claude-pet uninstall
```

This removes the `statusLine` entry from your Claude Code settings. Your plugin config directory at `~/.claude/plugins/claude-pet/` is preserved -- delete it manually for a full cleanup.

## Terminal Support

| Terminal | Pet Overlay | Metrics Bar | Notes |
|----------|-------------|-------------|-------|
| Ghostty | Yes | Yes | Recommended. Primary development target. |
| Kitty | Yes | Yes | Full support. |
| WezTerm | Yes | Yes | Full support. |
| iTerm2 | No | Yes | No Kitty graphics protocol. Metrics-only mode. |
| macOS Terminal | No | Yes | No Kitty graphics protocol. Metrics-only mode. |
| VS Code terminal | No | Yes | No Kitty graphics protocol. Metrics-only mode. |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup, project structure, and guidelines for adding new pet states and sprites.

## License

MIT -- see [LICENSE](LICENSE).
