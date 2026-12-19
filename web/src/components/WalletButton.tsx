import { useState } from 'react';
import { Wallet, Copy, LogOut, Zap, ExternalLink } from 'lucide-react';
import { app, toast, useApp } from '../lib/store';
import { WALLETS, signIn, signOut } from '../lib/wallet';
import { copy, fmtNum, shortAddr } from '../lib/util';
import { Avatar, Modal, Popover, closeModal } from './ui';

export function WalletButton({ compact }: { compact?: boolean }) {
  const me = useApp((s) => s.me);
  if (!me || me.kind !== 'wallet' || !me.wallet)
    return (
      <button className={compact ? 'btn' : 'btn primary'} style={{ height: 32 }} onClick={() => app.set({ modal: 'wallet' })}>
        <Wallet size={14} /> Connect
      </button>
    );
  return (
    <Popover
      align="right"
      width={250}
      trigger={(_o, toggle) => (
        <button className="wallet-pill" onClick={toggle}>
          <Avatar seed={me.wallet!} />
          {shortAddr(me.wallet)}
        </button>
      )}
    >
      {(close) => (
        <>
          <div style={{ padding: '8px 9px 10px' }}>
            <div className="muted" style={{ fontSize: 11.5 }}>
              Holding
            </div>
            <div style={{ fontWeight: 600, fontSize: 15 }}>
              {fmtNum(me.holdings, 2)} ${app.get().config?.brand.symbol}
            </div>
            <div className="muted" style={{ fontSize: 12 }}>
              Tier · {me.tier}
            </div>
          </div>
          <div className="divider" />
          <button className="menu-item" onClick={() => (close(), app.set({ modal: 'credits' }))}>
            <Zap size={14} /> Credits & tiers
          </button>
          <button className="menu-item" onClick={() => (copy(me.wallet!), toast('Address copied'), close())}>
            <Copy size={14} /> Copy address
          </button>
          <button className="menu-item" onClick={() => (close(), signOut())}>
            <LogOut size={14} /> Disconnect
          </button>
        </>
      )}
    </Popover>
  );
}

export function WalletModal() {
  const [busy, setBusy] = useState<string | null>(null);
  const cfg = useApp((s) => s.config);
  return (
    <Modal title="Connect a Solana wallet" onClose={closeModal} icon={<Wallet size={18} />}>
      <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>
        You’ll sign a one-time message to prove ownership. No transaction, no fees. Holding ${cfg?.brand.symbol} raises your daily AI credits.
      </p>
      <div className="tier-list">
        {WALLETS.map((w) => {
          const installed = !!w.get();
          return (
            <button
              key={w.id}
              className="tier-line"
              style={{ background: 'var(--surface)', cursor: 'pointer', textAlign: 'left' }}
              disabled={!!busy}
              onClick={async () => {
                setBusy(w.id);
                await signIn(w);
                setBusy(null);
              }}
            >
              <Avatar seed={w.name} size={26} />
              <span className="grow" style={{ fontWeight: 500 }}>
                {w.name}
              </span>
              {busy === w.id ? <span className="muted">Waiting for wallet…</span> : installed ? <span className="pill sage">Detected</span> : <span className="muted row" style={{ gap: 4 }}>Install <ExternalLink size={12} /></span>}
            </button>
          );
        })}
      </div>
    </Modal>
  );
}
