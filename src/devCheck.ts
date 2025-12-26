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
 * Find the creator of a token (first person to mint it)
 */
async function findTokenCreator(mint: string): Promise<string | null> {
  try {
    const mintPubkey = new PublicKey(mint);

    // Get ALL signatures for this mint address to find the very first one
    const sigs = await conn.getSignaturesForAddress(mintPubkey, {
      limit: 5 // Get more to ensure we find the creation
    });

    if (sigs.length === 0) {
      return null;
    }

    // The LAST signature in the list is the OLDEST (first transaction)
    // This is the mint creation transaction
    const creationSig = sigs[sigs.length - 1];
    
    const creationTx = await conn.getParsedTransaction(creationSig.signature, {
      maxSupportedTransactionVersion: 0
    });

    if (!creationTx || !creationTx.meta || creationTx.meta.err) {
      return null;
    }

    // Check if this is a Pump.fun token
    const pumpProgramId = new PublicKey(PUMP_PROGRAM_ID);
    const isPumpTx = creationTx.transaction.message.instructions.some(
      (ix: any) => {
        const programId = ix.programId;
        return programId && programId.equals(pumpProgramId);
      }
    );

    if (isPumpTx) {
      // For Pump.fun: The first signer (fee payer) is the dev/creator
      const creator = creationTx.transaction.message.accountKeys[0].pubkey.toBase58();
      if (VERBOSE) console.log(`   ✓ Pump.fun token detected`);
      return creator;
    }

    // For non-Pump.fun tokens: Look for the mint authority in parsed instructions
    const parsedInstructions = creationTx.transaction.message.instructions;
    
    for (const ix of parsedInstructions) {
      const parsed = (ix as any).parsed;
      
      // Look for InitializeMint or InitializeMint2 instruction
      if (parsed?.type === 'initializeMint' || parsed?.type === 'initializeMint2') {
        const mintAuthority = parsed.info?.mintAuthority;
        if (mintAuthority) {
          if (VERBOSE) console.log(`   ✓ Standard SPL token detected`);
          return mintAuthority;
        }
      }
    }

    // Fallback: Use the first signer as the creator
    const fallbackCreator = creationTx.transaction.message.accountKeys[0].pubkey.toBase58();
    if (VERBOSE) console.log(`   ✓ Using first signer as creator (fallback)`);
    return fallbackCreator;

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

      // FIXED: Added null check for tx.meta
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