import { Connection, PublicKey } from "@solana/web3.js";
import { RPC_HTTP, VERBOSE } from "./config";
import { processedTxs } from "./state";
import { checkDevAndMaybeSell } from "./devCheck";

const conn = new Connection(RPC_HTTP, "confirmed");

/**
 * Process a transaction and check if it's a token buy
 */
export async function handleBuyTx(signature: string) {
  // Prevent duplicate processing
  if (processedTxs.has(signature)) {
    if (VERBOSE) console.log(`⏭️ Already processed: ${signature}`);
    return;
  }

  processedTxs.add(signature);

  try {
    // Fetch parsed transaction with retry logic
    const tx = await fetchTransactionWithRetry(signature);
    
    if (!tx || !tx.meta) {
      if (VERBOSE) console.log(`⚠️ Could not fetch tx: ${signature}`);
      return;
    }

    // Check post-token balances to detect token acquisitions
    const postBalances = tx.meta.postTokenBalances;
    
    if (!postBalances || postBalances.length === 0) {
      if (VERBOSE) console.log(`ℹ️ No token changes in tx: ${signature}`);
      return;
    }

    // Find tokens that were ACQUIRED (balance increased)
    for (const balance of postBalances) {
      if (balance.owner && balance.uiTokenAmount.uiAmount && balance.uiTokenAmount.uiAmount > 0) {
        const mint = balance.mint;
        
        // Check if this is a NEW token (by comparing with pre-balances)
        const preBalance = tx.meta.preTokenBalances?.find(
          (b: any) => b.accountIndex === balance.accountIndex
        );

        const isNewAcquisition = !preBalance || 
          (preBalance.uiTokenAmount.uiAmount ?? 0) < balance.uiTokenAmount.uiAmount;

        if (isNewAcquisition) {
          console.log(`\n🆕 NEW TOKEN DETECTED: ${mint}`);
          console.log(`💰 Amount: ${balance.uiTokenAmount.uiAmount}`);
          console.log(`🔗 TX: https://solscan.io/tx/${signature}\n`);
          
          // Start the protection check
          await checkDevAndMaybeSell(mint);
        }
      }
    }

  } catch (error: any) {
    console.error(`❌ Error processing tx ${signature}:`, error.message);
  }
}

/**
 * Fetch transaction with exponential backoff retry
 */
async function fetchTransactionWithRetry(
  signature: string, 
  maxRetries = 3
): Promise<any> {
  for (let i = 0; i < maxRetries; i++) {
    try {
      const tx = await conn.getParsedTransaction(signature, {
        maxSupportedTransactionVersion: 0,
        commitment: "confirmed"
      });
      
      if (tx) return tx;
      
      // Wait before retry (exponential backoff)
      await new Promise(resolve => setTimeout(resolve, 1000 * Math.pow(2, i)));
      
    } catch (error) {
      if (i === maxRetries - 1) throw error;
      await new Promise(resolve => setTimeout(resolve, 1000 * Math.pow(2, i)));
    }
  }
  
  return null;
}

/**
 * Helper to format SOL amounts
 */
export function formatSOL(lamports: number): string {
  return (lamports / 1e9).toFixed(4);
}