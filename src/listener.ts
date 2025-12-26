import { Connection, PublicKey } from "@solana/web3.js";
import { RPC_HTTP, RPC_WS, YOUR_WALLET, VERBOSE } from "./config";
import { handleBuyTx } from "./utils";

const connection = new Connection(RPC_HTTP, {
  wsEndpoint: RPC_WS,
  commitment: "confirmed"
});

export function startListener() {
  console.log("🎧 Starting WebSocket listener...");
  console.log(`👀 Monitoring wallet: ${YOUR_WALLET}`);

  const walletPubkey = new PublicKey(YOUR_WALLET);

  // Subscribe to all logs for your wallet
  const subscriptionId = connection.onLogs(
    walletPubkey,
    async (logs) => {
      // Skip failed transactions
      if (logs.err) {
        if (VERBOSE) console.log(`⚠️ Skipping failed tx: ${logs.signature}`);
        return;
      }

      // Process successful transaction
      if (VERBOSE) console.log(`📥 New transaction detected: ${logs.signature}`);
      await handleBuyTx(logs.signature);
    },
    "confirmed"
  );

  console.log(`✅ Listener active (Subscription ID: ${subscriptionId})`);

  // Handle process termination gracefully
  process.on('SIGINT', () => {
    console.log('\n🛑 Stopping listener...');
    connection.removeOnLogsListener(subscriptionId);
    process.exit(0);
  });

  // Keep the process alive
  setInterval(() => {
    // Heartbeat
  }, 30000);
}