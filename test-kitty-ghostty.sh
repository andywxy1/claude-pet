#!/bin/bash
# Test Kitty graphics rendering directly in Ghostty.
# Run this in your Ghostty terminal to verify Kitty protocol works.

echo "Testing Kitty graphics protocol in this terminal..."
echo ""

# Generate a tiny 4x4 red square PNG in base64
# This is a minimal valid PNG (4x4 red pixels)
node -e "
const { PNG } = require('pngjs');
const png = new PNG({ width: 32, height: 32 });
// Fill with purple (Opus color)
for (let y = 0; y < 32; y++) {
  for (let x = 0; x < 32; x++) {
    const idx = (y * 32 + x) * 4;
    png.data[idx] = 0x8B;     // R
    png.data[idx + 1] = 0x5C; // G
    png.data[idx + 2] = 0xF6; // B
    png.data[idx + 3] = 255;  // A
  }
}
const buf = PNG.sync.write(png);
const b64 = buf.toString('base64');

// Write Kitty graphics directly to this terminal
const fs = require('fs');

// Transmit + display at current cursor position
const cmd = '\x1b_Gf=100,a=T,q=2;' + b64 + '\x1b\\\\';
process.stdout.write(cmd);

console.log('');
console.log('If you see a purple square above this text, Kitty graphics works!');
console.log('');

// Now test TTY discovery
const { openTTYChannel } = require('./dist/src/tty.js');
const ch = openTTYChannel();
if (ch) {
  console.log('TTY discovery: SUCCESS - found ' + ch.devicePath + ' (fd=' + ch.fd + ')');

  // Try rendering via TTY
  const cmd2 = '\x1b[5;40H\x1b_Gf=100,a=T,q=2;' + b64 + '\x1b\\\\';
  ch.write(cmd2);
  console.log('Wrote Kitty graphics via TTY fd - check row 5, col 40 for a second purple square');
  ch.close();
} else {
  console.log('TTY discovery: FAILED - no device found');
}
" 2>&1
