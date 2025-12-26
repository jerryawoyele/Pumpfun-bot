import { Connection, PublicKey } from "@solana/web3.js";
import { RPC_HTTP, TRUSTED_FUNDERS, PUMP_PROGRAM_ID, MIN_FUNDING_AMOUNT, VERBOSE } from "./config";
import { sellAll } from "./sell";
import { soldMints, devCache } from "./state";
import { formatSOL } from "./utils";

const conn = new Connection(RPC_HTTP, "confirmed");

/**
 * Main function: Check token creator and their funder
 * Sell if funder is not trusted
 */
export async function checkDevAndMaybeSell(mint: string) {
  // Skip if already sold
  if (soldMints.has(mint)) {
    console.log(`⏭️ Already sold: ${mint}`);
    return;
  }

  // Check cache first
  const cached = devCache.get(mint);
  if (cached) {
    console.log(`📦 Using cached data for ${mint}`);
    
    if (!cached.isTrusted) {
      console.log(`🚨 CACHED UNTRUSTED - SELLING`);
      soldMints.add(mint);
      await sellAll(mint);
    } else {
      console.log(`✅ CACHED TRUSTED - SAFE`);
    }
    return;
  }

  try {
    console.log(`🔍 Checking creator and funder for: ${mint}`);

    // Step 1: Find the token creator (dev)
    const dev = await findTokenCreator(mint);
    
    if (!dev) {
      console.log(`⚠️ Could not identify creator for ${mint}`);
      return;
    }

    console.log(`👤 Creator found: ${dev}`);

    // Step 2: Find who funded the creator
    const funder = await findDevFunder(dev);

    if (!funder) {
      console.log(`⚠️ Could not identify funder for creator ${dev}`);
      // Treat unknown funder as untrusted (safer)
      console.log(`🚨 UNKNOWN FUNDER - SELLING FOR SAFETY`);
      soldMints.add(mint);
      devCache.set(mint, {
        dev,
        funder: null,
        isTrusted: false,
        timestamp: Date.now()
      });
      await sellAll(mint);
      return;
    }

    console.log(`💰 Funder identified: ${funder}`);

    // Step 3: Check if funder is trusted
    const isTrusted = TRUSTED_FUNDERS.has(funder);

    // Cache the result
    devCache.set(mint, {
      dev,
      funder,
      isTrusted,
      timestamp: Date.now()
    });

    if (isTrusted) {
      console.log(`✅ TRUSTED FUNDER (${funder.slice(0, 8)}...) - SAFE ✅\n`);
    } else {
      console.log(`🚨 UNTRUSTED FUNDER (${funder.slice(0, 8)}...) - SELLING NOW! 🚨\n`);
      soldMints.add(mint);
      await sellAll(mint);
    }

  } catch (error: any) {
    console.error(`❌ Error in devCheck for ${mint}:`, error.message);
  }
}

/**
 * Find the creator of a token
 */
async function findTokenCreator(mint: string): Promise<string | null> {
  try {
    const mintPubkey = new PublicKey(mint);

    // Get signatures for this mint address
    const sigs = await conn.getSignaturesForAddress(mintPubkey, {
      limit: 10
    });

    if (sigs.length === 0) {
      return null;
    }

    // Check transactions from oldest to newest to find creation
    for (let i = sigs.length - 1; i >= 0; i--) {
      const tx = await conn.getParsedTransaction(sigs[i].signature, {
        maxSupportedTransactionVersion: 0
      });

      if (!tx || !tx.meta || tx.meta.err) continue;

      // Check if this transaction involved Pump.fun program
      const pumpProgramId = new PublicKey(PUMP_PROGRAM_ID);
      const isPumpTx = tx.transaction.message.instructions.some(
        (ix: any) => {
          const programId = ix.programId;
          return programId && programId.equals(pumpProgramId);
        }
      );

      if (isPumpTx) {
        // The first signer is typically the token creator on Pump.fun
        const creator = tx.transaction.message.accountKeys[0].pubkey.toBase58();
        return creator;
      }
    }

    // If not a Pump.fun token, get first signer from first tx
    const firstTx = await conn.getParsedTransaction(sigs[sigs.length - 1].signature, {
      maxSupportedTransactionVersion: 0
    });

    if (firstTx) {
      return firstTx.transaction.message.accountKeys[0].pubkey.toBase58();
    }

    return null;

  } catch (error: any) {
    console.error(`Error finding creator for ${mint}:`, error.message);
    return null;
  }
}

/**
 * Find who funded a developer wallet
 */
async function findDevFunder(dev: string): Promise<string | null> {
  try {
    const devPubkey = new PublicKey(dev);

    // Get transaction history (from oldest)
    const sigs = await conn.getSignaturesForAddress(devPubkey, {
      limit: 50
    });

    if (sigs.length === 0) return null;

    // Iterate from oldest to newest to find initial funding
    for (let i = sigs.length - 1; i >= 0; i--) {
      const tx = await conn.getParsedTransaction(sigs[i].signature, {
        maxSupportedTransactionVersion: 0
      });

      if (!tx || !tx.meta || tx.meta.err) continue;

      const pre = tx.meta.preBalances;
      const post = tx.meta.postBalances;
      const accounts = tx.transaction.message.accountKeys;

      // Find SOL transfers TO the dev
      for (let j = 0; j < accounts.length; j++) {
        const account = accounts[j].pubkey.toBase58();

        // Skip if this IS the dev
        if (account === dev) continue;

        const preBalance = pre[j];
        const postBalance = post[j];
        const devPreBalance = pre[0]; // Dev is always first
        const devPostBalance = post[0];

        // Calculate changes
        const accountLost = (preBalance - postBalance) / 1e9;
        const devGained = (devPostBalance - devPreBalance) / 1e9;

        // Check if this looks like a funding transaction
        if (accountLost > MIN_FUNDING_AMOUNT && devGained > MIN_FUNDING_AMOUNT) {
          if (VERBOSE) {
            console.log(`📤 Funder ${account.slice(0, 8)}... sent ${formatSOL(devPostBalance - devPreBalance)} SOL`);
          }
          return account;
        }
      }
    }

    return null;

  } catch (error: any) {
    console.error(`Error finding funder for ${dev}:`, error.message);
    return null;
  }
}