/**
 * Configuration loader for claude-pet.
 *
 * Reads config from ~/.claude/plugins/claude-pet/config.json.
 * Creates default config if the file doesn't exist.
 * Watches for file changes and reloads automatically.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ClaudePetConfig {
  petEnabled: boolean;
  metricsEnabled: boolean;
  animationSpeed: number;
  groundOffset: number;
}

// ---------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------

const DEFAULT_CONFIG: ClaudePetConfig = {
  petEnabled: true,
  metricsEnabled: true,
  animationSpeed: 1,
  groundOffset: 4,
};

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

function configDir(): string {
  return path.join(os.homedir(), '.claude', 'plugins', 'claude-pet');
}

function configPath(): string {
  return path.join(configDir(), 'config.json');
}

// ---------------------------------------------------------------------------
// Config loading
// ---------------------------------------------------------------------------

let currentConfig: ClaudePetConfig = { ...DEFAULT_CONFIG };
let watcher: fs.FSWatcher | null = null;

/**
 * Ensure the config directory and default config file exist.
 */
function ensureConfigExists(): void {
  try {
    const dir = configDir();
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const cfgPath = configPath();
    if (!fs.existsSync(cfgPath)) {
      fs.writeFileSync(cfgPath, JSON.stringify(DEFAULT_CONFIG, null, 2) + '\n', 'utf-8');
    }
  } catch {
    // Config creation failed — use defaults silently
  }
}

/**
 * Load config from disk.  Returns defaults on any error.
 */
function loadConfigFromDisk(): ClaudePetConfig {
  try {
    const cfgPath = configPath();
    if (!fs.existsSync(cfgPath)) {
      return { ...DEFAULT_CONFIG };
    }

    const raw = fs.readFileSync(cfgPath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<ClaudePetConfig>;

    // Merge with defaults (so missing keys get default values)
    return {
      petEnabled: typeof parsed.petEnabled === 'boolean' ? parsed.petEnabled : DEFAULT_CONFIG.petEnabled,
      metricsEnabled: typeof parsed.metricsEnabled === 'boolean' ? parsed.metricsEnabled : DEFAULT_CONFIG.metricsEnabled,
      animationSpeed: typeof parsed.animationSpeed === 'number' ? parsed.animationSpeed : DEFAULT_CONFIG.animationSpeed,
      groundOffset: typeof parsed.groundOffset === 'number' ? parsed.groundOffset : DEFAULT_CONFIG.groundOffset,
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Initialize the config system.  Creates default config if needed,
 * loads current values, and starts watching for changes.
 *
 * @returns The loaded config.
 */
export function initConfig(): ClaudePetConfig {
  ensureConfigExists();
  currentConfig = loadConfigFromDisk();
  startWatching();
  return currentConfig;
}

/**
 * Get the current config (cached in memory).
 */
export function getConfig(): ClaudePetConfig {
  return currentConfig;
}

/**
 * Stop the file watcher.  Call on shutdown.
 */
export function stopConfigWatcher(): void {
  if (watcher) {
    try {
      watcher.close();
    } catch {
      // Already closed
    }
    watcher = null;
  }
}

/**
 * Get the config directory path (for use by setup command).
 */
export function getConfigDir(): string {
  return configDir();
}

/**
 * Get the config file path (for use by setup command).
 */
export function getConfigPath(): string {
  return configPath();
}

// ---------------------------------------------------------------------------
// File watching
// ---------------------------------------------------------------------------

function startWatching(): void {
  if (watcher) return;

  try {
    const cfgPath = configPath();

    watcher = fs.watch(cfgPath, { persistent: false }, (_eventType) => {
      try {
        currentConfig = loadConfigFromDisk();
      } catch {
        // Reload failed — keep existing config
      }
    });

    // Don't let the watcher prevent the process from exiting
    watcher.unref();
  } catch {
    // Watching not supported — config only loaded at startup
  }
}
