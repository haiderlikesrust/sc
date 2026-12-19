// Manual claim → send cycle.
//   npm run claim:dry   → builds + simulates, sends nothing
//   npm run claim       → claims creator fees and forwards them to TOPUP_ADDRESS
//   add --force to claim even below MIN_CLAIM_SOL
import { runCycle, inspect } from '../treasury.js';
import { store } from '../store.js';
import { sol } from '../solana.js';

const dryRun = process.argv.includes('--dry-run');
const force = process.argv.includes('--force');

const info = await inspect(true);
console.log('\nCreator vault status');
console.log('  creator   ', info.creator || '(unknown)');
console.log('  mode      ', info.mode, info.graduated ? '(graduated → PumpSwap)' : '(bonding curve)');
console.log('  pending   ', sol(info.pendingLamports + info.bucketLamports).toFixed(6), 'SOL');
if (info.note) console.log('  note      ', info.note);

console.log(`\n${dryRun ? 'Dry run (simulate only)…' : 'Running claim → send…'}`);
const result = await runCycle({ dryRun, force });
console.log(JSON.stringify(result, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 2));
store.flushNow();
process.exit(result.error ? 1 : 0);
