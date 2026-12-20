import { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL } from '@solana/web3.js';
import bs58 from 'bs58';
import { config } from './config.js';

export const connection = new Connection(config.solana.rpcUrl, 'confirmed');
export { LAMPORTS_PER_SOL };

export function parsePubkey(s) {
  try {
    return new PublicKey(String(s || '').trim());
  } catch {
    return null;
  }
}

/** Accepts a base58 secret key or a JSON byte array ([12,34,...]). */
export function parseKeypair(secret) {
  if (!secret) return null;
  const s = secret.trim();
  try {
    if (s.startsWith('[')) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(s)));
    return Keypair.fromSecretKey(bs58.decode(s));
  } catch (e) {
    console.error('[solana] CREATOR_PRIVATE_KEY could not be parsed:', e.message);
    return null;
  }
}

const holdingsCache = new Map(); // wallet -> { at, amount }

/** UI amount of TOKEN_MINT held by a wallet (SPL Token + Token-2022). Cached 5 minutes. */
export async function tokenHoldings(wallet) {
  if (!config.token.mint) return 0;
  const hit = holdingsCache.get(wallet);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.amount;
  let amount = 0;
  let ttl = 5 * 60 * 1000;
  try {
    const res = await connection.getParsedTokenAccountsByOwner(new PublicKey(wallet), {
      mint: new PublicKey(config.token.mint),
    });
    for (const { account } of res.value) {
      const t = account.data?.parsed?.info?.tokenAmount;
      amount += Number(t?.uiAmountString ?? t?.uiAmount ?? 0);
    }
  } catch (e) {
    console.warn('[solana] holdings lookup failed:', e.message);
    if (hit) return hit.amount;
    ttl = 30 * 1000; // an RPC blip must not pin a holder to 0 tokens for 5 minutes
  }
  holdingsCache.set(wallet, { at: Date.now() - (5 * 60 * 1000 - ttl), amount });
  return amount;
}

export const sol = (lamports) => Number(lamports) / LAMPORTS_PER_SOL;
export const lamports = (solAmount) => Math.round(Number(solAmount) * LAMPORTS_PER_SOL);
