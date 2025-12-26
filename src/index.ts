import { startListener } from "./listener";
import { YOUR_WALLET, TRUSTED_FUNDERS } from "./config";

console.log(`
╔════════════════════════════════════════════════════════╗
║                                                        ║
║        🛡️  SOLANA POST-BUY GUARD BOT 🛡️               ║
║                                                        ║
║  Automatically protects you from rug pulls by          ║
║  checking token creator funding sources                ║
║                                                        ║
╚════════════════════════════════════════════════════════╝
`);

console.log(`📊 Configuration:`);
console.log(`   Monitored Wallet: ${YOUR_WALLET}`);
console.log(`   Trusted Funders: ${TRUSTED_FUNDERS.size} addresses`);
console.log(`   Mode: Post-Buy Protection\n`);

console.log(`⚙️ Bot Logic:`);
console.log(`   1️⃣  Detect when YOU buy a token`);
console.log(`   2️⃣  Find the token creator`);
console.log(`   3️⃣  Find who funded the creator`);
console.log(`   4️⃣  If funder is NOT trusted → SELL immediately`);
console.log(`   5️⃣  If funder IS trusted → Keep token\n`);

console.log(`🚀 Starting bot...\n`);

// Start the listener
startListener();

// Keep process alive and show status
setInterval(() => {
  const now = new Date().toLocaleTimeString();
  process.stdout.write(`\r⏰ Bot running... ${now} | Press Ctrl+C to stop`);
}, 1000);