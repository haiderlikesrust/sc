// Treasury worker — claims pump.fun creator fees and forwards them to TOPUP_ADDRESS (e.g. a SolCard).
//
//   trades of the token → creator fees accrue in pump.fun vaults
//   → this worker claims them into the creator wallet (official pump SDK, PumpPortal fallback)
//   → forwards the claimed SOL to TOPUP_ADDRESS → card → OpenRouter credits → AI for holders.
//
// Handles: bonding-curve vault, PumpSwap (graduated) vault, un-swept v3 fee buckets, and coins that
// use pump.fun fee sharing (distribute instead of collect). Nothing moves unless CLAIM_ENABLED=true.
import {
  ComputeBudgetProgram,
  PublicKey,
  SystemProgram,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import {
  OnlinePumpSdk,
  PUMP_SDK,
  PUMP_PROGRAM_ID,
  PUMP_AMM_PROGRAM_ID,
  PUMP_FEE_PROGRAM_ID,
  hasCoinCreatorMigratedToSharingConfig,
} from '@pump-fun/pump-sdk';
import { config } from './config.js';
import { store } from './store.js';
import { connection, parseKeypair, parsePubkey, sol, lamports } from './solana.js';

const T = config.treasury;
const keypair = parseKeypair(T.creatorKey);
const topup = parsePubkey(T.topupAddress);
const mint = parsePubkey(config.token.mint);
const NATIVE = 'So11111111111111111111111111111111111111112';
const ZERO = '11111111111111111111111111111111';
const COMPUTE_BUDGET = ComputeBudgetProgram.programId.toBase58();

// Programs a third-party (PumpPortal) claim transaction is allowed to touch.
const ALLOWED_PROGRAMS = new Set([
  COMPUTE_BUDGET,
  '11111111111111111111111111111111', // System
  PUMP_PROGRAM_ID.toBase58(),
  PUMP_AMM_PROGRAM_ID.toBase58(),
  PUMP_FEE_PROGRAM_ID.toBase58(),
  'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL', // Associated Token
  'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', // SPL Token
  'TokenzQdBNbLqP5VEhdkAS6EPFLC1PE5yjvL8S6F6ae', // Token-2022
]);

let sdk = null;
const getSdk = () => (sdk ||= new OnlinePumpSdk(connection));
const tre = () => store.data.treasury;
let running = false;
let nextRunAt = null;

function log(type, data = {}) {
  const ev = { type, at: new Date().toISOString(), ...data };
  tre().events.unshift(ev);
  tre().events = tre().events.slice(0, 200);
  store.save();
  const amt = data.lamports ? ` ${sol(data.lamports).toFixed(6)} SOL` : '';
  console.log(`[treasury] ${type}${amt}${data.sig ? ` ${data.sig}` : ''}${data.note ? ` — ${data.note}` : ''}`);
  return ev;
}

const isSolQuote = (q) => !q || q === NATIVE || q === ZERO;

async function buildTx(ixs) {
  const clean = ixs.filter((ix) => ix.programId.toBase58() !== COMPUTE_BUDGET);
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  const message = new TransactionMessage({
    payerKey: keypair.publicKey,
    recentBlockhash: blockhash,
    instructions: [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: T.priorityMicroLamports }),
      ...clean,
    ],
  }).compileToV0Message();
  const tx = new VersionedTransaction(message);
  tx.sign([keypair]);
  return { tx, blockhash, lastValidBlockHeight };
}

async function submit({ tx, blockhash, lastValidBlockHeight }, label) {
  const sig = await connection.sendTransaction(tx, { maxRetries: 3 });
  const conf = await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed');
  if (conf.value.err) throw new Error(`${label} failed on-chain: ${JSON.stringify(conf.value.err)}`);
  return sig;
}

async function simulate(tx) {
  const sim = await connection.simulateTransaction(tx, {
    sigVerify: false,
    replaceRecentBlockhash: true,
    accounts: { encoding: 'base64', addresses: [keypair.publicKey.toBase58()] },
  });
  return sim.value;
}

/** Net lamport change of the fee payer (creator) in a confirmed tx. */
async function netChange(sig, fallbackPre) {
  for (let i = 0; i < 5; i++) {
    const t = await connection.getTransaction(sig, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 }).catch(() => null);
    if (t?.meta) return t.meta.postBalances[0] - t.meta.preBalances[0];
    await new Promise((r) => setTimeout(r, 1500));
  }
  const post = await connection.getBalance(keypair.publicKey, 'confirmed');
  return post - fallbackPre;
}

// ── inspection (cached) ─────────────────────────────────────
let inspectCache = { at: 0, value: null };

export async function inspect(force = false) {
  if (!force && inspectCache.value && Date.now() - inspectCache.at < 60_000) return inspectCache.value;
  const info = { creator: null, mode: 'direct', pendingLamports: 0, bucketLamports: 0, graduated: false, quote: 'SOL', note: null, curve: null };
  let bc = null;
  if (mint) {
    try {
      bc = await getSdk().fetchBondingCurve(mint);
    } catch (e) {
      info.note = `Bonding curve not found for TOKEN_MINT (${e.message.slice(0, 80)})`;
    }
  }
  const creator = keypair?.publicKey || bc?.creator || null;
  info.creator = creator?.toBase58() || null;
  if (bc) {
    info.curve = bc;
    info.graduated = Boolean(bc.complete);
    info.bucketLamports = Number(bc.creatorFee?.toString?.() || 0);
    const q = bc.quoteMint?.toBase58?.();
    info.quote = isSolQuote(q) ? 'SOL' : q;
    try {
      if (hasCoinCreatorMigratedToSharingConfig({ mint, creator: bc.creator })) info.mode = 'sharing';
    } catch {}
  }
  try {
    if (info.mode === 'sharing') {
      const r = await getSdk().getMinimumDistributableFee(mint, keypair?.publicKey);
      info.pendingLamports = Number(r.distributableFees?.toString?.() || 0);
      info.canDistribute = Boolean(r.canDistribute);
      info.bucketLamports = 0; // already counted by the view
    } else if (creator) {
      info.pendingLamports = Number((await getSdk().getCreatorVaultBalanceBothPrograms(creator)).toString());
    }
  } catch (e) {
    info.note = `Vault read failed: ${e.message.slice(0, 100)}`;
  }
  inspectCache = { at: Date.now(), value: info };
  return info;
}

// ── claim strategies ────────────────────────────────────────
async function sdkClaimIxs(info) {
  const creator = keypair.publicKey;
  if (info.mode === 'sharing') {
    const { instructions } = await getSdk().buildDistributeCreatorFeesInstructions(mint, { payer: creator });
    return instructions;
  }
  const ixs = [];
  const bc = info.curve;
  if (bc && info.bucketLamports > 0 && bc.creator.equals(creator)) {
    // v3 trades leave fees in a bucket on the curve; sweep it into the vault first (same tx).
    ixs.push(await PUMP_SDK.sweepCreatorFeeInstruction({ payer: creator, mint, creator, quoteMint: bc.quoteMint }));
  }
  ixs.push(...(await getSdk().collectCoinCreatorFeeInstructions(creator, creator)));
  return ixs;
}

async function pumpPortalTx() {
  const r = await fetch('https://pumpportal.fun/api/trade-local', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ publicKey: keypair.publicKey.toBase58(), action: 'collectCreatorFee', priorityFee: 0.00001, pool: 'pump' }),
    signal: AbortSignal.timeout(20_000),
  });
  if (r.status !== 200) throw new Error(`PumpPortal ${r.status}: ${(await r.text()).slice(0, 160)}`);
  const tx = VersionedTransaction.deserialize(new Uint8Array(await r.arrayBuffer()));

  // Never blindly sign a third-party transaction: allow-list programs and forbid token moves signed by us.
  const keys = tx.message.staticAccountKeys.map((k) => k.toBase58());
  const me = keys.indexOf(keypair.publicKey.toBase58());
  if (me !== 0) throw new Error('PumpPortal tx: unexpected fee payer');
  for (const ix of tx.message.compiledInstructions) {
    const program = keys[ix.programIdIndex];
    if (!ALLOWED_PROGRAMS.has(program)) throw new Error(`PumpPortal tx touches an unexpected program: ${program}`);
    const isToken = program.startsWith('Tokenkeg') || program.startsWith('Tokenz');
    if (isToken && ix.accountKeyIndexes.includes(me)) throw new Error('PumpPortal tx tries to move tokens from the creator wallet');
  }
  tx.sign([keypair]);

  // Simulate and require the creator balance not to drop by more than fees.
  const pre = await connection.getBalance(keypair.publicKey, 'confirmed');
  const sim = await simulate(tx);
  if (sim.err) throw new Error(`PumpPortal tx simulation failed: ${JSON.stringify(sim.err)}`);
  const post = sim.accounts?.[0]?.lamports;
  if (typeof post === 'number' && post < pre - lamports(0.003)) throw new Error('PumpPortal tx would reduce the creator balance — refused');
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  return { tx, blockhash, lastValidBlockHeight, simulatedNet: typeof post === 'number' ? post - pre : null };
}

async function claim(info, dryRun) {
  const pre = await connection.getBalance(keypair.publicKey, 'confirmed');
  let built;
  let via = 'sdk';
  if (T.method === 'pumpportal' && info.mode !== 'sharing') {
    built = await pumpPortalTx();
    via = 'pumpportal';
  } else {
    try {
      built = await buildTx(await sdkClaimIxs(info));
      if (dryRun) {
        const sim = await simulate(built.tx);
        if (sim.err) throw new Error(`simulation: ${JSON.stringify(sim.err)} ${(sim.logs || []).slice(-3).join(' | ')}`);
        built.simulatedNet = typeof sim.accounts?.[0]?.lamports === 'number' ? sim.accounts[0].lamports - pre : null;
      }
    } catch (e) {
      if (!T.fallbackPumpPortal || info.mode === 'sharing') throw e;
      log('warn', { note: `SDK claim failed (${e.message.slice(0, 120)}); trying PumpPortal` });
      built = await pumpPortalTx();
      via = 'pumpportal';
    }
  }
  if (dryRun) return { dryRun: true, via, simulatedNetLamports: built.simulatedNet ?? null };
  const sig = await submit(built, 'claim');
  const net = await netChange(sig, pre);
  return { sig, via, netLamports: net };
}

async function forward(dryRun) {
  const bal = await connection.getBalance(keypair.publicKey, 'confirmed');
  const avail = Math.max(0, bal - lamports(T.reserveSol) - 10_000);
  const amount = T.sweepMode === 'all' ? avail : Math.min(avail, tre().pendingSendLamports);
  if (amount < lamports(T.minSendSol)) {
    return { skipped: true, amount, reason: `below MIN_SEND_SOL (${sol(amount).toFixed(6)} ready)` };
  }
  const ix = SystemProgram.transfer({ fromPubkey: keypair.publicKey, toPubkey: topup, lamports: amount });
  const built = await buildTx([ix]);
  if (dryRun) {
    const sim = await simulate(built.tx);
    return { dryRun: true, amount, ok: !sim.err, err: sim.err || null };
  }
  const sig = await submit(built, 'send');
  tre().totalSentLamports += amount;
  tre().pendingSendLamports = Math.max(0, tre().pendingSendLamports - amount);
  log('send', { lamports: amount, sig, to: topup.toBase58() });
  return { sig, amount };
}

/** One claim → send cycle. */
export async function runCycle({ dryRun = false, force = false } = {}) {
  if (running) return { skipped: 'already running' };
  running = true;
  const result = { at: new Date().toISOString(), dryRun };
  try {
    if (!keypair) throw new Error('CREATOR_PRIVATE_KEY is missing or invalid');
    if (!topup) throw new Error('TOPUP_ADDRESS is missing or invalid');
    if (topup.equals(keypair.publicKey)) throw new Error('TOPUP_ADDRESS must differ from the creator wallet');

    const info = await inspect(true);
    if (info.quote !== 'SOL') log('warn', { note: `Coin is quoted in ${info.quote}; only SOL fees are forwarded` });
    const claimable = info.pendingLamports + info.bucketLamports;
    result.claimableLamports = claimable;
    result.mode = info.mode;

    if (claimable >= lamports(T.minClaimSol) || force) {
      const c = await claim(info, dryRun);
      result.claim = c;
      if (!dryRun) {
        const gained = Math.max(0, c.netLamports || 0);
        tre().totalClaimedLamports += gained;
        tre().pendingSendLamports += gained;
        log('claim', { lamports: gained, sig: c.sig, via: c.via, note: info.mode === 'sharing' ? 'fee-sharing distribution' : undefined });
      }
    } else {
      result.claim = { skipped: true, reason: `only ${sol(claimable).toFixed(6)} SOL waiting (MIN_CLAIM_SOL ${T.minClaimSol})` };
    }

    result.send = await forward(dryRun);
    if (!dryRun) {
      tre().lastRunAt = result.at;
      tre().lastError = null;
    }
    inspectCache.at = 0;
  } catch (e) {
    result.error = e.message;
    if (!dryRun) {
      tre().lastError = { at: result.at, message: e.message };
      log('error', { note: e.message.slice(0, 300) });
    }
  } finally {
    running = false;
    store.save();
  }
  return result;
}

// ── OpenRouter balance (what the top-ups turned into) ──────
let orCache = { at: 0, value: null };
async function openrouterBalance() {
  if (!config.openrouter.key) return null;
  if (orCache.value && Date.now() - orCache.at < 5 * 60_000) return orCache.value;
  try {
    const r = await fetch(`${config.openrouter.base}/credits`, { headers: { Authorization: `Bearer ${config.openrouter.key}` }, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(String(r.status));
    const d = (await r.json()).data || {};
    orCache = { at: Date.now(), value: { totalUsd: d.total_credits ?? null, usedUsd: d.total_usage ?? null, remainingUsd: d.total_credits != null ? d.total_credits - d.total_usage : null } };
  } catch {
    orCache = { at: Date.now(), value: null };
  }
  return orCache.value;
}

const mask = (a) => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : null);

export async function publicStatus() {
  const t = tre();
  let info = null;
  try {
    info = await inspect();
  } catch {}
  const totals = store.data.totals;
  return {
    enabled: T.enabled,
    configured: Boolean(keypair && topup),
    mint: config.token.mint || null,
    creator: info?.creator || (keypair ? keypair.publicKey.toBase58() : null),
    topup: mask(topup?.toBase58()),
    mode: info?.mode || 'direct',
    graduated: info?.graduated || false,
    pendingSol: info ? sol(info.pendingLamports + info.bucketLamports) : null,
    totalClaimedSol: sol(t.totalClaimedLamports),
    totalSentSol: sol(t.totalSentLamports),
    awaitingSendSol: sol(t.pendingSendLamports),
    intervalMinutes: T.intervalMinutes,
    sweepMode: T.sweepMode,
    lastRunAt: t.lastRunAt,
    nextRunAt,
    lastError: t.lastError?.message || null,
    events: t.events.filter((e) => e.type === 'claim' || e.type === 'send').slice(0, 12).map(({ type, at, lamports: l, sig }) => ({ type, at, sol: sol(l || 0), sig })),
    openrouter: await openrouterBalance(),
    platform: { requests: totals.requests, spentUsd: Math.round(totals.usd * 100) / 100, tokens: totals.tokensIn + totals.tokensOut, cachedTokens: totals.cachedTokens },
    note: info?.note || null,
  };
}

export function startTreasury() {
  if (!T.enabled) {
    console.log('[treasury] CLAIM_ENABLED=false — worker idle (status still visible).');
    return;
  }
  if (!keypair || !topup) {
    console.warn('[treasury] enabled but CREATOR_PRIVATE_KEY / TOPUP_ADDRESS missing — worker idle.');
    return;
  }
  const every = T.intervalMinutes * 60_000;
  const tick = async () => {
    nextRunAt = new Date(Date.now() + every).toISOString();
    await runCycle();
  };
  console.log(`[treasury] worker on — creator ${keypair.publicKey.toBase58()} → ${mask(topup.toBase58())} every ${T.intervalMinutes}m (${T.sweepMode})`);
  nextRunAt = new Date(Date.now() + 20_000).toISOString();
  setTimeout(tick, 20_000);
  setInterval(tick, every).unref();
}
