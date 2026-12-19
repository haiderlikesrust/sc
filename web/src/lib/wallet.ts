// Phantom / Solflare / Backpack via their injected providers — no heavy adapter library needed.
import bs58 from 'bs58';
import { postJSON, refreshMe } from './api';
import { app, toast } from './store';

interface Provider {
  publicKey?: { toString(): string } | null;
  isConnected?: boolean;
  connect(opts?: { onlyIfTrusted?: boolean }): Promise<{ publicKey: { toString(): string } } | void>;
  disconnect(): Promise<void>;
  signMessage(msg: Uint8Array, enc?: string): Promise<{ signature: Uint8Array } | Uint8Array>;
}

export interface WalletOption {
  id: string;
  name: string;
  url: string;
  get: () => Provider | undefined;
}

const w = window as any;
export const WALLETS: WalletOption[] = [
  { id: 'phantom', name: 'Phantom', url: 'https://phantom.com/download', get: () => w.phantom?.solana ?? (w.solana?.isPhantom ? w.solana : undefined) },
  { id: 'solflare', name: 'Solflare', url: 'https://solflare.com/download', get: () => (w.solflare?.isSolflare ? w.solflare : undefined) },
  { id: 'backpack', name: 'Backpack', url: 'https://backpack.app/download', get: () => w.backpack?.solana ?? w.backpack },
];

export const installedWallets = () => WALLETS.filter((x) => x.get());

export async function signIn(option: WalletOption) {
  const provider = option.get();
  if (!provider) {
    window.open(option.url, '_blank', 'noopener');
    return;
  }
  try {
    const res = await provider.connect();
    const pk = (res && 'publicKey' in res ? res.publicKey : provider.publicKey)?.toString();
    if (!pk) throw new Error('Wallet did not return an address');
    const { nonce, message } = await postJSON<{ nonce: string; message: string }>('/api/auth/nonce', { wallet: pk });
    const signed = await provider.signMessage(new TextEncoder().encode(message), 'utf8');
    const sig = signed instanceof Uint8Array ? signed : signed.signature;
    await postJSON('/api/auth/verify', { wallet: pk, nonce, signature: bs58.encode(sig) });
    localStorage.setItem('solcode:wallet', option.id);
    await refreshMe();
    app.set({ modal: null });
    toast('Wallet connected ☀︎');
  } catch (e: any) {
    const msg = e?.message || String(e);
    toast(/reject|denied|cancel/i.test(msg) ? 'Sign-in cancelled' : msg, 'error');
  }
}

export async function signOut() {
  await postJSON('/api/auth/logout', {}).catch(() => {});
  const id = localStorage.getItem('solcode:wallet');
  const p = WALLETS.find((x) => x.id === id)?.get();
  p?.disconnect().catch(() => {});
  localStorage.removeItem('solcode:wallet');
  await refreshMe();
  toast('Disconnected');
}
