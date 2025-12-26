import { 
  Connection, 
  Keypair, 
  PublicKey, 
  Transaction, 
  VersionedTransaction,
  sendAndConfirmTransaction 
} from "@solana/web3.js";
import { getAssociatedTokenAddress, createCloseAccountInstruction } from "@solana/spl-token";
import { RPC_HTTP, SLIPPAGE_BPS } from "./config";
import { sellAttempts, MAX_SELL_ATTEMPTS } from "./state";
import fetch from "cross-fetch";

const conn = new Connection(RPC_HTTP, "confirmed");
const WSOL = new PublicKey("So11111111111111111111111111111111111111112");

/**
 * Sell entire token balance using Jupiter API v6
 */
export async function sellAll(mint: string) {
  try {
    // Check sell attempt limit
    const attempts = sellAttempts.get(mint) || 0;
    if (attempts >= MAX_SELL_ATTEMPTS) {
      console.log(`⚠️ Max sell attempts reached for ${mint}`);
      return;
    }

    sellAttempts.set(mint, attempts + 1);

    // Load wallet from environment
    const wallet = Keypair.fromSecretKey(
      Uint8Array.from(JSON.parse(process.env.PRIVATE_KEY!))
    );

    console.log(`💼 Wallet: ${wallet.publicKey.toBase58()}`);

    const mintPubkey = new PublicKey(mint);

    // Get token account address
    const tokenAccount = await getAssociatedTokenAddress(
      mintPubkey,
      wallet.publicKey
    );

    console.log(`🔍 Checking balance...`);

    // Get current token balance
    let balance;
    try {
      balance = await conn.getTokenAccountBalance(tokenAccount);
    } catch (error) {
      console.error(`❌ Token account not found for ${mint}`);
      return;
    }

    if (!balance.value.uiAmount || balance.value.uiAmount === 0) {
      console.log(`⚠️ Zero balance for ${mint} - nothing to sell`);
      return;
    }

    const amount = balance.value.amount;
    console.log(`💎 Current balance: ${balance.value.uiAmount} tokens`);
    console.log(`📊 Raw amount: ${amount}`);

    // Get quote from Jupiter API
    console.log(`🔄 Getting Jupiter quote...`);
    const quoteResponse = await fetch(
      `https://quote-api.jup.ag/v6/quote?inputMint=${mint}&outputMint=${WSOL.toBase58()}&amount=${amount}&slippageBps=${SLIPPAGE_BPS}`
    );

    if (!quoteResponse.ok) {
      console.error(`❌ Jupiter quote failed: ${quoteResponse.statusText}`);
      return;
    }

    const quoteData = await quoteResponse.json();

    if (!quoteData || quoteData.error) {
      console.error(`❌ No routes found: ${quoteData?.error || 'Unknown error'}`);
      return;
    }

    console.log(`✨ Quote received:`);
    console.log(`   Expected output: ${(Number(quoteData.outAmount) / 1e9).toFixed(6)} SOL`);
    console.log(`   Price impact: ${quoteData.priceImpactPct}%`);

    // Get swap transaction
    console.log(`⚡ Building swap transaction...`);
    const swapResponse = await fetch('https://quote-api.jup.ag/v6/swap', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        quoteResponse: quoteData,
        userPublicKey: wallet.publicKey.toBase58(),
        wrapAndUnwrapSol: true,
        dynamicComputeUnitLimit: true,
        prioritizationFeeLamports: 'auto'
      })
    });

    if (!swapResponse.ok) {
      console.error(`❌ Swap transaction failed: ${swapResponse.statusText}`);
      return;
    }

    const { swapTransaction } = await swapResponse.json();

    // Deserialize and sign transaction
    const swapTransactionBuf = Buffer.from(swapTransaction, 'base64');
    const transaction = VersionedTransaction.deserialize(swapTransactionBuf);
    transaction.sign([wallet]);

    // Send transaction
    console.log(`📤 Sending transaction...`);
    const rawTransaction = transaction.serialize();
    const txid = await conn.sendRawTransaction(rawTransaction, {
      skipPreflight: false,
      maxRetries: 3
    });

    // Wait for confirmation
    console.log(`⏳ Waiting for confirmation...`);
    const confirmation = await conn.confirmTransaction(txid, 'confirmed');

    if (confirmation.value.err) {
      console.error(`❌ Transaction failed:`, confirmation.value.err);
      return;
    }

    console.log(`\n✅ ✅ ✅ SELL SUCCESSFUL ✅ ✅ ✅`);
    console.log(`📝 Transaction: https://solscan.io/tx/${txid}`);
    console.log(`🎉 Token ${mint} sold!\n`);

    return txid;

  } catch (error: any) {
    console.error(`❌ Sell failed for ${mint}:`, error.message);

    // Handle specific error types
    if (error.message?.includes("slippage")) {
      console.log(`⚠️ Slippage too high - market moved too fast`);
    } else if (error.message?.includes("insufficient")) {
      console.log(`⚠️ Insufficient balance or SOL for fees`);
    } else if (error.message?.includes("blockhash")) {
      console.log(`⚠️ Transaction expired - retrying might help`);
    }
  }
}

/**
 * Helper: Close token account after selling to reclaim rent
 */
export async function closeTokenAccount(mint: string, wallet: Keypair) {
  try {
    const mintPubkey = new PublicKey(mint);
    const tokenAccount = await getAssociatedTokenAddress(
      mintPubkey,
      wallet.publicKey
    );

    const transaction = new Transaction().add(
      createCloseAccountInstruction(
        tokenAccount,
        wallet.publicKey,
        wallet.publicKey
      )
    );

    const signature = await sendAndConfirmTransaction(conn, transaction, [wallet]);
    console.log(`♻️ Token account closed: ${signature}`);
  } catch (error: any) {
    console.error(`Failed to close token account:`, error.message);
  }
}