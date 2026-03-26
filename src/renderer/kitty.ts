/**
 * Kitty graphics protocol renderer for claude-pet.
 *
 * All writes go to the TTY file descriptor, never stdout.
 * Uses alternating image IDs for flicker-free frame replacement.
 *
 * Protocol reference:
 *   https://sw.kovidgoyal.net/kitty/graphics-protocol/
 */

import type { TTYChannel } from '../tty.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const CHUNK_SIZE = 4096;  // Max base64 bytes per Kitty protocol chunk

// ---------------------------------------------------------------------------
// Low-level protocol helpers
// ---------------------------------------------------------------------------

/**
 * Transmit a PNG buffer and display it at the given terminal position.
 *
 * The image is sent as base64-encoded chunks using the Kitty graphics
 * protocol.  Cursor position is saved/restored around the operation.
 *
 * @param tty      Open TTY channel.
 * @param pngBuf   Raw PNG file bytes.
 * @param imageId  Numeric image ID for later deletion.
 * @param row      1-based terminal row.
 * @param col      1-based terminal column.
 */
export function transmitAndDisplay(
  tty: TTYChannel,
  pngBuf: Buffer,
  imageId: number,
  row: number,
  col: number,
): void {
  const b64 = pngBuf.toString('base64');

  // Build the complete escape sequence as a single string to reduce
  // the number of writeSync syscalls from ~7-8 down to 1.
  const parts: string[] = [];

  // Save cursor + move to target position
  parts.push('\x1b[s');
  parts.push(`\x1b[${row};${col}H`);

  // Chunk the base64 data
  const chunks: string[] = [];
  for (let i = 0; i < b64.length; i += CHUNK_SIZE) {
    chunks.push(b64.slice(i, i + CHUNK_SIZE));
  }

  if (chunks.length === 0) {
    // Empty image — restore cursor and bail
    tty.write('\x1b[s\x1b[u');
    return;
  }

  for (let i = 0; i < chunks.length; i++) {
    const isFirst = i === 0;
    const isLast = i === chunks.length - 1;

    let params: string;
    if (isFirst) {
      // a=T: transmit and display
      // f=100: PNG format
      // i=ID: image identifier
      // p=1: placement ID
      // q=2: quiet mode (suppress responses)
      // z=1000: high z-index to render ON TOP of text
      // K=1: persistent placement — survives CSI 2J (Ghostty fork extension)
      // m=1: more chunks follow (omit if this is also the last)
      params = `a=T,f=100,i=${imageId},p=1,q=2,z=1000,K=1${!isLast ? ',m=1' : ''}`;
    } else {
      // Continuation chunk: only the "more" flag
      params = `m=${isLast ? 0 : 1}`;
    }

    parts.push(`\x1b_G${params};${chunks[i]}\x1b\\`);
  }

  // Restore cursor
  parts.push('\x1b[u');

  // Single atomic write to TTY — reduces syscalls and visual tearing
  tty.write(parts.join(''));
}

/**
 * Delete a specific image by its ID.
 *
 * @param tty      Open TTY channel.
 * @param imageId  The image ID to delete.
 */
export function deleteImage(tty: TTYChannel, imageId: number): void {
  tty.write(`\x1b_Ga=d,d=i,i=${imageId},q=2\x1b\\`);
}

/**
 * Delete ALL Kitty images.  Used during shutdown cleanup.
 *
 * @param tty  Open TTY channel.
 */
export function deleteAllImages(tty: TTYChannel): void {
  tty.write(`\x1b_Ga=d,d=a,q=2\x1b\\`);
}

// ---------------------------------------------------------------------------
// High-level renderer with double-buffered image IDs
// ---------------------------------------------------------------------------

export class KittyRenderer {
  private currentImageId: number;
  private nextImageId: number;
  private readonly tty: TTYChannel;

  constructor(tty: TTYChannel, startId = 100) {
    this.tty = tty;
    this.currentImageId = startId;
    this.nextImageId = startId + 1;
  }

  /**
   * Render a single frame.  Uses alternating image IDs so the new image
   * appears before the old one is deleted, eliminating flicker.
   */
  renderFrame(pngBuf: Buffer, row: number, col: number): void {
    const oldId = this.currentImageId;

    // Swap IDs
    this.currentImageId = this.nextImageId;
    this.nextImageId = oldId;

    // Display new image, then delete old
    transmitAndDisplay(this.tty, pngBuf, this.currentImageId, row, col);
    deleteImage(this.tty, oldId);
  }

  /**
   * Clean up all images.  Call on shutdown.
   */
  cleanup(): void {
    deleteAllImages(this.tty);
  }
}
