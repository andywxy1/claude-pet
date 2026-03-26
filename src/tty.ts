/**
 * TTY device discovery for claude-pet.
 *
 * Claude Code spawns statusLine processes without a controlling terminal,
 * so /dev/tty returns ENXIO.  We walk the process tree via `ps` to find
 * an ancestor that owns a real TTY device, then open that device for
 * writing.
 *
 * Platform support:
 *   macOS  -> /dev/ttysNNN
 *   Linux  -> /dev/pts/N
 */

import * as fs from 'node:fs';
import { execSync } from 'node:child_process';

// ---------------------------------------------------------------------------
// TTY discovery
// ---------------------------------------------------------------------------

/**
 * Attempt to find and open a writable TTY device.
 *
 * Strategy:
 *   1. Try /dev/tty (standard controlling terminal).
 *   2. Walk the process tree via `ps -o pid=,ppid=,tty=` up to 15 levels.
 *   3. For each ancestor with a non-empty TTY field, try opening the device.
 *
 * @returns The device path and open file descriptor, or null if unavailable.
 */
export function discoverTTYDevice(): { path: string; fd: number } | null {
  // SKIP /dev/tty — when Claude Code spawns us, /dev/tty may resolve to
  // Ink's internal PTY, not the user's actual terminal (Ghostty).
  // Ink would immediately overwrite any Kitty graphics we render there.
  // Instead, always walk the process tree to find the real terminal device.

  // Walk the process tree
  let pid = process.ppid;

  for (let depth = 0; depth < 15; depth++) {
    try {
      const info = execSync(`ps -o pid=,ppid=,tty= -p ${pid}`, {
        encoding: 'utf8',
        timeout: 2000,
        stdio: ['pipe', 'pipe', 'pipe'],
      }).trim();

      const parts = info.split(/\s+/);
      if (parts.length < 3) break;

      const tty = parts[2];

      if (tty && tty !== '??' && tty !== '?') {
        const devPath = `/dev/${tty}`;
        try {
          const fd = fs.openSync(devPath, 'w');
          return { path: devPath, fd };
        } catch {
          // Permission denied or unavailable — keep climbing
        }
      }

      const parentPid = parseInt(parts[1], 10);
      if (!parentPid || parentPid <= 1) break;
      pid = parentPid;
    } catch {
      break;
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// TTY channel wrapper
// ---------------------------------------------------------------------------

export interface TTYChannel {
  readonly devicePath: string;
  readonly fd: number;
  write(data: string | Buffer): void;
  close(): void;
}

/**
 * Open a TTY channel.  Returns null if no TTY device can be found.
 */
export function openTTYChannel(): TTYChannel | null {
  const result = discoverTTYDevice();
  if (!result) return null;

  let closed = false;

  return {
    devicePath: result.path,
    fd: result.fd,

    write(data: string | Buffer): void {
      if (closed) return;
      try {
        if (typeof data === 'string') {
          fs.writeSync(result.fd, data);
        } else {
          fs.writeSync(result.fd, data);
        }
      } catch {
        // TTY write failure — swallow to prevent crash
      }
    },

    close(): void {
      if (closed) return;
      closed = true;
      try {
        fs.closeSync(result.fd);
      } catch {
        // Already closed
      }
    },
  };
}
