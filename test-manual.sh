#!/usr/bin/env bash
#
# test-manual.sh — Manual testing script for claude-pet.
#
# Pipes mock JSON to the process to simulate Claude Code's stdin feed.
# Tests both metrics bar output (stdout) and Kitty graphics rendering (TTY).
#
# Usage:
#   chmod +x test-manual.sh
#   ./test-manual.sh
#
# Requirements:
#   - Node.js >= 18
#   - tsx (installed as devDependency)
#   - Kitty-protocol terminal (Ghostty, Kitty, WezTerm) for graphics test

set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
ENTRY="${PROJECT_DIR}/src/index.ts"

echo "=== claude-pet manual test ==="
echo "Project: ${PROJECT_DIR}"
echo "Entry:   ${ENTRY}"
echo ""

# Check dependencies
if ! command -v npx &>/dev/null; then
  echo "[ERROR] npx not found. Install Node.js >= 18."
  exit 1
fi

# -------------------------------------------------------------------------
# Test 1: Metrics bar output (single JSON line)
# -------------------------------------------------------------------------
echo "--- Test 1: Metrics Bar Output ---"
echo "Sending mock JSON and checking stdout..."
echo ""

echo '{"model":{"display_name":"Claude Opus 4","id":"claude-opus-4-20260301"},"context_window":{"size":200000,"current_usage":{"input_tokens":15000,"output_tokens":3000,"cache_creation_tokens":1000,"cache_read_tokens":500},"used_percentage":12},"rate_limits":{"five_hour":{"used_percentage":25,"resets_at":"2026-03-25T20:00:00Z"},"seven_day":{"used_percentage":8,"resets_at":"2026-03-31T00:00:00Z"}},"transcript_path":"","cwd":"/tmp"}' \
  | npx tsx "${ENTRY}" 2>/dev/null || true

echo ""
echo "[OK] Metrics bar test complete. Check output above for ANSI-colored bar."
echo ""

# -------------------------------------------------------------------------
# Test 2: Progressive state updates (multi-line feed)
# -------------------------------------------------------------------------
echo "--- Test 2: Progressive State Updates ---"
echo "Simulating usage increasing over time..."
echo ""

{
  # Initial state - low usage, Sonnet model
  echo '{"model":{"display_name":"Claude Sonnet 4.5","id":"claude-sonnet-4-5-20260301"},"context_window":{"size":200000,"current_usage":{"input_tokens":5000,"output_tokens":1000,"cache_creation_tokens":0,"cache_read_tokens":0},"used_percentage":5},"rate_limits":{"five_hour":{"used_percentage":10,"resets_at":"2026-03-25T20:00:00Z"},"seven_day":{"used_percentage":3,"resets_at":"2026-03-31T00:00:00Z"}},"transcript_path":"","cwd":"/tmp"}'

  # High usage - warning threshold
  echo '{"context_window":{"used_percentage":78},"rate_limits":{"five_hour":{"used_percentage":75,"resets_at":"2026-03-25T20:00:00Z"},"seven_day":{"used_percentage":40,"resets_at":"2026-03-31T00:00:00Z"}}}'

  # Critical usage
  echo '{"context_window":{"used_percentage":92},"rate_limits":{"five_hour":{"used_percentage":91,"resets_at":"2026-03-25T19:30:00Z"},"seven_day":{"used_percentage":88,"resets_at":"2026-03-31T00:00:00Z"}}}'

} | npx tsx "${ENTRY}" 2>/dev/null || true

echo ""
echo "[OK] Progressive test complete."
echo ""

# -------------------------------------------------------------------------
# Test 3: Model switching
# -------------------------------------------------------------------------
echo "--- Test 3: Model Switching ---"
echo "Testing different model display names..."
echo ""

{
  echo '{"model":{"display_name":"Claude Opus 4","id":"claude-opus-4-20260301"},"context_window":{"used_percentage":30},"rate_limits":{"five_hour":{"used_percentage":20,"resets_at":""},"seven_day":{"used_percentage":5,"resets_at":""}},"transcript_path":"","cwd":"/tmp"}'
  echo '{"model":{"display_name":"Claude Haiku 3.5","id":"claude-haiku-3-5-20260301"}}'
  echo '{"model":{"display_name":"Claude Sonnet 4.5","id":"claude-sonnet-4-5-20260301"}}'
} | npx tsx "${ENTRY}" 2>/dev/null || true

echo ""
echo "[OK] Model switching test complete."
echo ""

echo "=== All manual tests complete ==="
echo ""
echo "Expected output: ANSI-colored metrics bars with model name, context %,"
echo "cost in USD, and rate limit percentages. Colors shift from green to"
echo "amber to rose as values increase."
echo ""
echo "For graphics testing, run in a Kitty-protocol terminal (Ghostty/Kitty/WezTerm)."
