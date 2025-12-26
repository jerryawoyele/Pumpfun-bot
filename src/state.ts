/**
 * In-memory state management
 * Prevents duplicate processing and tracking
 */

// Track processed transactions to avoid duplicates
export const processedTxs = new Set<string>();

// Track tokens we've already sold
export const soldMints = new Set<string>();

// Track sell attempts to prevent infinite retries
export const sellAttempts = new Map<string, number>();

// Maximum sell attempts per token
export const MAX_SELL_ATTEMPTS = 2;

// Cache for dev addresses we've already checked
export const devCache = new Map<string, {
  dev: string;
  funder: string | null;
  isTrusted: boolean;
  timestamp: number;
}>();

// Cache expiry (5 minutes)
export const CACHE_EXPIRY_MS = 5 * 60 * 1000;

// Clear old cache entries periodically
setInterval(() => {
  const now = Date.now();
  for (const [mint, data] of devCache.entries()) {
    if (now - data.timestamp > CACHE_EXPIRY_MS) {
      devCache.delete(mint);
    }
  }
}, 60000); // Clean every minute