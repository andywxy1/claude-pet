#!/bin/bash
# =============================================================================
# debug-kitty-live.sh — Live Kitty Graphics Debug for Claude Code
# =============================================================================
#
# PURPOSE: Diagnose why Kitty graphics written from a statusLine subprocess
#          are not visible in Ghostty, even though the writes succeed.
#
# HOW TO RUN:
#   1. Open Ghostty
#   2. Start Claude Code in one pane (or just have it running)
#   3. In a SECOND pane (split), run: bash debug-kitty-live.sh
#
# The script will:
#   - Find Claude Code's TTY
#   - Write test images to multiple locations
#   - Log what happens
#   - Test all hypotheses about why images might not be visible
# =============================================================================

set -euo pipefail

LOG="/tmp/debug-kitty-live-$(date +%s).log"
exec > >(tee -a "$LOG") 2>&1

echo "========================================="
echo "  Kitty Graphics Live Debug"
echo "  $(date)"
echo "  Log: $LOG"
echo "========================================="
echo ""

# ---------------------------------------------------------------------------
# Helper: Generate a 64x64 solid-color PNG as base64 using pngjs
# Args: R G B label
# ---------------------------------------------------------------------------
generate_png_b64() {
  local R=$1 G=$2 B=$3
  node -e "
    const { PNG } = require('$PWD/node_modules/pngjs');
    const png = new PNG({ width: 64, height: 64 });
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        const idx = (y * 64 + x) * 4;
        png.data[idx]     = $R;
        png.data[idx + 1] = $G;
        png.data[idx + 2] = $B;
        png.data[idx + 3] = 255;
      }
    }
    process.stdout.write(PNG.sync.write(png).toString('base64'));
  "
}

# ---------------------------------------------------------------------------
# Helper: Write Kitty image to a specific fd/device
# Args: device_or_fd  base64_data  image_id  row  col  label
# ---------------------------------------------------------------------------
write_kitty_image() {
  local DEVICE=$1
  local B64=$2
  local IMG_ID=$3
  local ROW=$4
  local COL=$5
  local LABEL=$6

  # Build the full escape: save cursor, move, transmit+display, restore cursor
  local ESC_SEQ
  ESC_SEQ=$(printf '\033[s\033[%d;%dH\033_Ga=T,f=100,i=%d,p=1,q=2;%s\033\\\033[u' \
    "$ROW" "$COL" "$IMG_ID" "$B64")

  echo "[$(date +%H:%M:%S.%N)] Writing $LABEL image (id=$IMG_ID) at row=$ROW col=$COL to $DEVICE"
  printf '%s' "$ESC_SEQ" > "$DEVICE"
  local STATUS=$?
  echo "[$(date +%H:%M:%S.%N)] Write status: $STATUS"
}

# ---------------------------------------------------------------------------
# Helper: Write Kitty image with z-index (for H4 testing)
# ---------------------------------------------------------------------------
write_kitty_image_zindex() {
  local DEVICE=$1
  local B64=$2
  local IMG_ID=$3
  local ROW=$4
  local COL=$5
  local ZINDEX=$6
  local LABEL=$7

  local ESC_SEQ
  ESC_SEQ=$(printf '\033[s\033[%d;%dH\033_Ga=T,f=100,i=%d,p=1,q=2,z=%d;%s\033\\\033[u' \
    "$ROW" "$COL" "$IMG_ID" "$B64" "$ZINDEX")

  echo "[$(date +%H:%M:%S.%N)] Writing $LABEL image (id=$IMG_ID, z=$ZINDEX) at row=$ROW col=$COL to $DEVICE"
  printf '%s' "$ESC_SEQ" > "$DEVICE"
  echo "[$(date +%H:%M:%S.%N)] Write status: $?"
}

# ---------------------------------------------------------------------------
# STEP 0: Identify our own TTY
# ---------------------------------------------------------------------------
echo "--- STEP 0: Own TTY info ---"
OWN_TTY=$(tty)
echo "This script's TTY: $OWN_TTY"
echo "TERM=$TERM"
echo "TERM_PROGRAM=${TERM_PROGRAM:-unset}"
echo ""

# ---------------------------------------------------------------------------
# STEP 1: Find Claude Code's TTY
# ---------------------------------------------------------------------------
echo "--- STEP 1: Find Claude Code's TTY ---"
echo ""

# Look for claude processes
echo "All 'claude' processes:"
ps aux | grep -i '[c]laude' | head -20 || echo "(none found)"
echo ""

# Find specific claude process and its TTY
CLAUDE_TTY=""
CLAUDE_PID=""

# Try to find the main claude process (not grep, not this script)
while IFS= read -r line; do
  pid=$(echo "$line" | awk '{print $2}')
  tty_field=$(echo "$line" | awk '{print $7}')
  cmd=$(echo "$line" | awk '{for(i=11;i<=NF;i++) printf "%s ", $i; print ""}')

  if [[ "$tty_field" != "??" && "$tty_field" != "?" && -n "$tty_field" ]]; then
    echo "  PID=$pid  TTY=$tty_field  CMD=$cmd"
    if [[ -z "$CLAUDE_TTY" ]]; then
      CLAUDE_TTY="/dev/$tty_field"
      CLAUDE_PID=$pid
    fi
  fi
done < <(ps aux | grep -i '[c]laude' | grep -v 'debug-kitty' || true)

echo ""

if [[ -z "$CLAUDE_TTY" ]]; then
  echo "WARNING: Could not find Claude Code with a TTY."
  echo "Trying alternative: looking for node processes with 'claude' in args..."

  while IFS= read -r line; do
    pid=$(echo "$line" | awk '{print $1}')
    tty_field=""
    tty_field=$(ps -o tty= -p "$pid" 2>/dev/null || true)
    if [[ -n "$tty_field" && "$tty_field" != "??" ]]; then
      CLAUDE_TTY="/dev/$tty_field"
      CLAUDE_PID=$pid
      echo "  Found: PID=$pid TTY=$CLAUDE_TTY"
      break
    fi
  done < <(pgrep -f 'claude' 2>/dev/null || true)
fi

if [[ -z "$CLAUDE_TTY" ]]; then
  echo ""
  echo "No Claude Code TTY found. Will only test on own terminal."
  echo "Start Claude Code in another pane and re-run this script."
  CLAUDE_TTY=""
else
  echo "Using Claude TTY: $CLAUDE_TTY (PID: $CLAUDE_PID)"
fi
echo ""

# ---------------------------------------------------------------------------
# STEP 2: Generate test images
# ---------------------------------------------------------------------------
echo "--- STEP 2: Generate test images ---"

echo -n "Generating RED 64x64 PNG... "
RED_B64=$(generate_png_b64 255 0 0)
echo "done (${#RED_B64} base64 chars)"

echo -n "Generating GREEN 64x64 PNG... "
GREEN_B64=$(generate_png_b64 0 255 0)
echo "done (${#GREEN_B64} base64 chars)"

echo -n "Generating BLUE 64x64 PNG... "
BLUE_B64=$(generate_png_b64 0 100 255)
echo "done (${#BLUE_B64} base64 chars)"

echo ""

# ---------------------------------------------------------------------------
# STEP 3: CONTROL TEST — Write to own terminal (/dev/tty)
# ---------------------------------------------------------------------------
echo "--- STEP 3: CONTROL TEST (own terminal via /dev/tty) ---"
echo ""
echo "Writing RED square at row=2, col=2 via /dev/tty..."
write_kitty_image "/dev/tty" "$RED_B64" 50 2 2 "RED-CONTROL"
echo ""
echo ">>> Look at row 2, col 2 — do you see a RED square?"
echo ">>> (If not, Kitty graphics is broken in this terminal entirely)"
echo ""
sleep 2

# ---------------------------------------------------------------------------
# STEP 4: CONTROL TEST — Write to own TTY device path
# ---------------------------------------------------------------------------
echo "--- STEP 4: CONTROL TEST (own terminal via device path: $OWN_TTY) ---"
echo ""
echo "Writing GREEN square at row=2, col=40 via $OWN_TTY..."
write_kitty_image "$OWN_TTY" "$GREEN_B64" 51 2 40 "GREEN-CONTROL"
echo ""
echo ">>> Look at row 2, col 40 — do you see a GREEN square?"
echo ""
sleep 2

# ---------------------------------------------------------------------------
# STEP 5: H3 — Compare TTY devices
# ---------------------------------------------------------------------------
echo "--- STEP 5: H3 TEST — TTY device comparison ---"
echo ""
echo "Our /dev/tty resolves to: $OWN_TTY"

if [[ -n "$CLAUDE_TTY" ]]; then
  echo "Claude's TTY:              $CLAUDE_TTY"

  if [[ "$OWN_TTY" == "$CLAUDE_TTY" ]]; then
    echo "RESULT: SAME TTY! If control test works but Claude's images don't, H3 is eliminated."
  else
    echo "RESULT: DIFFERENT TTY. This could explain why images don't appear."
    echo "  Our TTY and Claude's TTY are on different terminal devices."
    echo "  Images written to $CLAUDE_TTY will appear on a DIFFERENT terminal."
  fi

  # Also check what the statusLine process tree would discover
  echo ""
  echo "Simulating TTY discovery as claude-pet would do it:"
  node -e "
    const { discoverTTYDevice } = require('$PWD/dist/src/tty.js');
    const result = discoverTTYDevice();
    if (result) {
      console.log('  discoverTTYDevice() => ' + result.path + ' (fd=' + result.fd + ')');
      require('fs').closeSync(result.fd);
    } else {
      console.log('  discoverTTYDevice() => null (failed!)');
    }
  " 2>&1 || echo "  (could not run TTY discovery — build might be needed)"
fi
echo ""

# ---------------------------------------------------------------------------
# STEP 6: Write to Claude's TTY (if found)
# ---------------------------------------------------------------------------
if [[ -n "$CLAUDE_TTY" ]]; then
  echo "--- STEP 6: Write to Claude's TTY ($CLAUDE_TTY) ---"
  echo ""

  # H2: Try multiple positions
  echo "H2 TEST: Writing BLUE square at multiple positions on $CLAUDE_TTY..."

  write_kitty_image "$CLAUDE_TTY" "$BLUE_B64" 60 1 1 "BLUE-pos1x1"
  sleep 0.5
  write_kitty_image "$CLAUDE_TTY" "$BLUE_B64" 61 1 80 "BLUE-pos1x80"
  sleep 0.5
  write_kitty_image "$CLAUDE_TTY" "$BLUE_B64" 62 10 40 "BLUE-pos10x40"
  sleep 0.5

  # Get terminal size of Claude's TTY
  ROWS=$(stty -f "$CLAUDE_TTY" size 2>/dev/null | awk '{print $1}' || echo "?")
  COLS=$(stty -f "$CLAUDE_TTY" size 2>/dev/null | awk '{print $2}' || echo "?")
  echo "Claude TTY size: ${ROWS}x${COLS}"

  if [[ "$ROWS" != "?" ]]; then
    LAST_ROW=$((ROWS - 2))
    write_kitty_image "$CLAUDE_TTY" "$BLUE_B64" 63 "$LAST_ROW" 1 "BLUE-bottom"
  fi

  echo ""
  echo ">>> Check the terminal where Claude Code is running."
  echo ">>> Do you see ANY blue squares at row 1 col 1, row 1 col 80,"
  echo ">>> row 10 col 40, or near the bottom?"
  echo ""
  sleep 2

  # H4: Try different Kitty graphics flags
  echo "--- STEP 6b: H4 TEST — Different Kitty flags ---"
  echo ""

  # Without placement ID
  echo "Writing without placement ID (p= omitted)..."
  ESC_NOPLACEMENT=$(printf '\033[s\033[3;2H\033_Ga=T,f=100,i=70,q=2;%s\033\\\033[u' "$RED_B64")
  printf '%s' "$ESC_NOPLACEMENT" > "$CLAUDE_TTY"
  echo "  Written (id=70, no p=). Status: $?"
  sleep 0.5

  # With z-index
  echo "Writing with z-index=1000 (on top of everything)..."
  write_kitty_image_zindex "$CLAUDE_TTY" "$GREEN_B64" 71 3 40 1000 "GREEN-zindex1000"
  sleep 0.5

  # With virtual placement
  echo "Writing with Unicode placement (virtual)..."
  ESC_VIRTUAL=$(printf '\033[s\033[5;2H\033_Ga=T,f=100,i=72,U=1,q=2;%s\033\\\033[u' "$RED_B64")
  printf '%s' "$ESC_VIRTUAL" > "$CLAUDE_TTY"
  echo "  Written virtual placement (id=72, U=1). Status: $?"
  sleep 0.5

  echo ""

  # H1/H5: Repeated writes to detect clearing
  echo "--- STEP 6c: H1/H5 TEST — Repeated writes to detect clearing ---"
  echo ""
  echo "Writing RED square to row 1, col 1 every second for 10 iterations..."
  echo "If the image appears and disappears, Ink is likely clearing it."
  echo ""

  for i in $(seq 1 10); do
    TS=$(date +%H:%M:%S.%N)
    IMG_ID=$((80 + i))
    write_kitty_image "$CLAUDE_TTY" "$RED_B64" "$IMG_ID" 1 1 "RED-repeat-$i"
    sleep 1
  done

  echo ""
  echo "Repeated write test complete."

else
  echo "--- STEP 6: SKIPPED (no Claude TTY found) ---"
  echo ""
  echo "Instead, testing if images persist on OWN terminal with simulated clearing..."
  echo ""

  # Simulate what Ink might do
  echo "Writing RED at row 3, col 2..."
  write_kitty_image "/dev/tty" "$RED_B64" 60 3 2 "RED-persist"
  sleep 1

  echo "Now sending CSI 2K (erase line) on row 3..."
  printf '\033[3;1H\033[2K' > /dev/tty
  sleep 1
  echo ">>> Is the red square still visible? (If yes, erase-line does NOT clear Kitty images)"
  echo ""

  echo "Writing GREEN at row 5, col 2..."
  write_kitty_image "/dev/tty" "$GREEN_B64" 61 5 2 "GREEN-persist"
  sleep 1

  echo "Now sending CSI 2J (erase screen)..."
  printf '\033[2J' > /dev/tty
  sleep 1
  echo ">>> Is the green square still visible? (If yes, erase-screen does NOT clear Kitty images)"
  echo ""

  echo "Writing BLUE at row 7, col 2..."
  write_kitty_image "/dev/tty" "$BLUE_B64" 62 7 2 "BLUE-persist"
  sleep 1

  echo "Now writing spaces over the image position..."
  printf '\033[7;2H                                ' > /dev/tty
  sleep 1
  echo ">>> Is the blue square still visible? (Text overwrite vs image layer)"
fi

echo ""

# ---------------------------------------------------------------------------
# STEP 7: Summary
# ---------------------------------------------------------------------------
echo "========================================="
echo "  DEBUG SUMMARY"
echo "========================================="
echo ""
echo "Our TTY:      $OWN_TTY"
echo "Claude TTY:   ${CLAUDE_TTY:-NOT FOUND}"
echo "Same device:  $( [[ "$OWN_TTY" == "${CLAUDE_TTY:-}" ]] && echo YES || echo NO )"
echo ""
echo "Key questions to answer:"
echo "  1. Did the RED control square appear at row 2, col 2?"
echo "  2. Did the GREEN control square appear at row 2, col 40?"
echo "  3. Did any BLUE squares appear on Claude's terminal?"
echo "  4. Did repeated writes show images appearing then vanishing?"
echo "  5. Did z-index or virtual placements work differently?"
echo ""
echo "Full log saved to: $LOG"
echo ""
echo "========================================="
echo "  NEXT STEPS"
echo "========================================="
echo ""
echo "If control tests work but Claude TTY writes don't:"
echo "  -> The TTY device might be Ink's internal PTY, not Ghostty's"
echo "  -> Run: ls -la $OWN_TTY ${CLAUDE_TTY:-/dev/null}"
echo "  -> Run: lsof -p $CLAUDE_PID 2>/dev/null | grep /dev/tty"
echo ""
echo "If images appear then vanish on Claude's TTY:"
echo "  -> Ink is overwriting them. Run debug-ink-behavior.js for details."
echo ""
echo "If nothing works on Claude's TTY but control tests work:"
echo "  -> The fd might be a different PTY. Run debug-ink-behavior.js"
echo "     to trace Ink's PTY setup."
