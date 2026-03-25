/**
 * Cost calculator for claude-pet.
 *
 * Pure function: takes a model ID and token counts, returns a cost breakdown
 * in USD.  Falls back to zero cost if the model is unrecognised.
 */

import { PRICING, type ModelPricing } from '../constants.js';
import type { TokenUsage, CostBreakdown } from '../types.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Find the pricing entry whose key is the longest prefix of `modelId`.
 *
 * Example: modelId "claude-opus-4-6-20260301" matches "claude-opus-4-6"
 * before the shorter "claude-opus-4".
 */
function findPricing(modelId: string): ModelPricing | null {
  let bestMatch: ModelPricing | null = null;
  let bestLen = 0;

  for (const prefix of Object.keys(PRICING)) {
    if (modelId.startsWith(prefix) && prefix.length > bestLen) {
      bestMatch = PRICING[prefix];
      bestLen = prefix.length;
    }
  }

  return bestMatch;
}

/**
 * Convert a token count and a per-million-tokens rate to USD.
 */
function tokenCost(tokens: number, ratePerMillion: number): number {
  return (tokens / 1_000_000) * ratePerMillion;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Calculate the session cost from token usage and the active model.
 *
 * If the model ID does not match any known pricing prefix the function
 * returns a zero-cost breakdown rather than throwing.
 */
export function calculateCost(modelId: string, tokens: TokenUsage): CostBreakdown {
  const pricing = findPricing(modelId);

  if (!pricing) {
    return {
      inputCost: 0,
      outputCost: 0,
      cacheReadCost: 0,
      cacheWriteCost: 0,
      totalCost: 0,
    };
  }

  const inputCost      = tokenCost(tokens.input_tokens, pricing.input);
  const outputCost     = tokenCost(tokens.output_tokens, pricing.output);
  const cacheWriteCost = tokenCost(tokens.cache_creation_tokens, pricing.cacheWrite);
  const cacheReadCost  = tokenCost(tokens.cache_read_tokens, pricing.cacheRead);
  const totalCost      = inputCost + outputCost + cacheWriteCost + cacheReadCost;

  return { inputCost, outputCost, cacheReadCost, cacheWriteCost, totalCost };
}
