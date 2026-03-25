#!/usr/bin/env node
/**
 * claude-pet CLI — setup and uninstall commands.
 *
 * Usage:
 *   npx claude-pet setup      — Configure Claude Code to use claude-pet
 *   npx claude-pet uninstall  — Remove claude-pet from Claude Code config
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

const CLAUDE_SETTINGS_PATH = path.join(os.homedir(), '.claude', 'settings.json');
const PLUGIN_DIR = path.join(os.homedir(), '.claude', 'plugins', 'claude-pet');
const PLUGIN_CONFIG_PATH = path.join(PLUGIN_DIR, 'config.json');

// ---------------------------------------------------------------------------
// Default config
// ---------------------------------------------------------------------------

const DEFAULT_CONFIG = {
  petEnabled: true,
  metricsEnabled: true,
  animationSpeed: 1,
  groundOffset: 4,
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function readJsonFile(filePath: string): Record<string, unknown> | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Write JSON atomically: write to a temp file in the same directory, then
 * rename.  This prevents partial writes from corrupting the file if the
 * process is interrupted mid-write or another process reads concurrently.
 */
function writeJsonFile(filePath: string, data: Record<string, unknown>): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = filePath + '.tmp.' + process.pid;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2) + '\n', 'utf-8');
  fs.renameSync(tmpPath, filePath);
}

function resolvePackageEntry(): string {
  // When compiled: __dirname = <project>/dist/bin/
  // When running via tsx: __dirname = <project>/bin/
  const projectRoot = path.resolve(__dirname, '..');

  // Check for compiled entry (dist/src/index.js relative to project root)
  const distEntry = path.join(projectRoot, 'dist', 'src', 'index.js');
  if (fs.existsSync(distEntry)) {
    return `node ${distEntry}`;
  }

  // Also check if we're already inside dist/ (compiled bin/)
  const distEntrySibling = path.resolve(__dirname, '..', 'src', 'index.js');
  if (fs.existsSync(distEntrySibling)) {
    return `node ${distEntrySibling}`;
  }

  // Development mode: use tsx
  const srcEntry = path.join(projectRoot, 'src', 'index.ts');
  return `npx tsx ${srcEntry}`;
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

function setup(): void {
  console.log('Setting up claude-pet...\n');

  // 1. Create plugin config directory
  if (!fs.existsSync(PLUGIN_DIR)) {
    fs.mkdirSync(PLUGIN_DIR, { recursive: true });
    console.log(`  Created config directory: ${PLUGIN_DIR}`);
  } else {
    console.log(`  Config directory exists: ${PLUGIN_DIR}`);
  }

  // 2. Create default config if missing
  if (!fs.existsSync(PLUGIN_CONFIG_PATH)) {
    writeJsonFile(PLUGIN_CONFIG_PATH, DEFAULT_CONFIG);
    console.log(`  Created default config: ${PLUGIN_CONFIG_PATH}`);
  } else {
    console.log(`  Config file exists: ${PLUGIN_CONFIG_PATH}`);
  }

  // 3. Update Claude Code settings
  const command = resolvePackageEntry();

  // Re-read settings right before writing to minimise the race window
  const settings = readJsonFile(CLAUDE_SETTINGS_PATH) ?? {};

  // Back up the original file before modifying (best-effort)
  if (fs.existsSync(CLAUDE_SETTINGS_PATH)) {
    try {
      const backupPath = CLAUDE_SETTINGS_PATH + '.backup';
      fs.copyFileSync(CLAUDE_SETTINGS_PATH, backupPath);
      console.log(`  Backed up settings to: ${backupPath}`);
    } catch {
      // Backup failure is non-fatal
    }
  }

  // Preserve existing settings, only set/update statusLine
  // Claude Code expects statusLine to be an object: { type: "command", command: "..." }
  settings.statusLine = {
    type: 'command',
    command: command,
  };

  writeJsonFile(CLAUDE_SETTINGS_PATH, settings);
  console.log(`  Updated Claude Code settings: ${CLAUDE_SETTINGS_PATH}`);
  console.log(`  statusLine command: ${command}`);

  console.log('\nSetup complete! Restart Claude Code to activate the pet.');
  console.log('\nConfiguration: ' + PLUGIN_CONFIG_PATH);
  console.log('  petEnabled:     true    — Show the pet sprite');
  console.log('  metricsEnabled: true    — Show the metrics bar');
  console.log('  animationSpeed: 1       — Animation speed multiplier');
  console.log('  groundOffset:   4       — Rows from bottom for pet ground');
}

function uninstall(): void {
  console.log('Uninstalling claude-pet...\n');

  // Remove statusLine from Claude Code settings
  const settings = readJsonFile(CLAUDE_SETTINGS_PATH);
  if (settings && 'statusLine' in settings) {
    delete settings.statusLine;
    writeJsonFile(CLAUDE_SETTINGS_PATH, settings);
    console.log(`  Removed statusLine from: ${CLAUDE_SETTINGS_PATH}`);
  } else {
    console.log('  No statusLine found in Claude Code settings.');
  }

  console.log('\nUninstall complete. The plugin config directory was preserved at:');
  console.log(`  ${PLUGIN_DIR}`);
  console.log('Delete it manually if you want a full cleanup.');
}

function showHelp(): void {
  console.log(`
claude-pet — A virtual pet companion for Claude Code

Usage:
  npx claude-pet setup       Configure Claude Code to use claude-pet
  npx claude-pet uninstall   Remove claude-pet from Claude Code config
  npx claude-pet --help      Show this help message

The pet displays as a Kitty graphics overlay in your terminal,
with a metrics bar showing model, context usage, cost, and rate limits.

Requires a Kitty-protocol compatible terminal (Kitty, Ghostty, WezTerm).
Falls back to metrics-only mode if no compatible terminal is detected.
`);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

const command = process.argv[2];

switch (command) {
  case 'setup':
    setup();
    break;
  case 'uninstall':
    uninstall();
    break;
  case '--help':
  case '-h':
  case 'help':
    showHelp();
    break;
  default:
    if (command) {
      console.error(`Unknown command: ${command}\n`);
    }
    showHelp();
    process.exit(command ? 1 : 0);
}
