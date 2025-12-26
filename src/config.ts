import dotenv from 'dotenv';
dotenv.config();

// Validate required environment variables
if (!process.env.HELIUS_API_KEY) {
  throw new Error("❌ Missing HELIUS_API_KEY in .env file");
}

if (!process.env.PRIVATE_KEY) {
  throw new Error("❌ Missing PRIVATE_KEY in .env file");
}

if (!process.env.YOUR_WALLET) {
  throw new Error("❌ Missing YOUR_WALLET in .env file");
}

// RPC Configuration
export const HELIUS_API_KEY = process.env.HELIUS_API_KEY;
export const RPC_HTTP = `https://mainnet.helius-rpc.com/?api-key=${HELIUS_API_KEY}`;
export const RPC_WS = `wss://mainnet.helius-rpc.com/?api-key=${HELIUS_API_KEY}`;

// Your wallet address to monitor
export const YOUR_WALLET = process.env.YOUR_WALLET;

// Trusted exchange addresses that fund legitimate devs
export const TRUSTED_FUNDERS = new Set([
  "iGdFcQoyR2MwbXMHQskhmNsqddZ6rinsipHc4TNSdwu", // Bybit
  "ASTyfSima4LLAdDgoFGkgqoKowG1LZFDr9fAQrg7iaJZ", // MEXC
// "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9", // Binance (example)
  // Add more trusted exchanges here
]);

// Pump.fun program ID
export const PUMP_PROGRAM_ID = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";

// Sell configuration
export const SLIPPAGE_BPS = 1000; // 10% slippage for emergency sells
export const MIN_FUNDING_AMOUNT = 0.01; // Minimum SOL to consider as "funding"
export const PRIORITY_FEE_LEVEL = 'medium'; // Fast & reliable
export const MAX_PRIORITY_FEE_LAMPORTS = 1000000; // Max 0.001 SOL (~$0.20-$0.40)

// Compute unit limit (lower = cheaper, but might fail)
export const COMPUTE_UNIT_LIMIT = 300000; // Increased for more complex swaps


// Logging
export const VERBOSE = true; // Set to false to reduce logs