import { useEffect } from 'react';
import { Zap, ExternalLink, ArrowRight } from 'lucide-react';
import { refreshMe, refreshTreasury } from '../lib/api';
import { app, useApp } from '../lib/store';
import { fmtNum, timeAgo } from '../lib/util';
import { Modal, closeModal } from './ui';

export function CreditsModal() {
  const me = useApp((s) => s.me);
  const cfg = useApp((s) => s.config);
  const t = useApp((s) => s.treasury);
  useEffect(() => {
    refreshMe();
    refreshTreasury();
  }, []);
  const sym = cfg?.brand.symbol || 'TOKEN';
  const pct = me ? Math.min(100, (me.usedCredits / Math.max(0.0001, me.limitCredits)) * 100) : 0;
  const tiers = cfg?.credits.tiers || [];

  return (
    <Modal title="Credits" onClose={closeModal} icon={<Zap size={18} color="var(--sun)" />} wide>
      <div className="kv">
        <div>
          <div className="k">Left today</div>
          <div className="v">{me ? fmtNum(Math.floor(me.remainingCredits)) : '—'}</div>
        </div>
        <div>
          <div className="k">Daily allowance</div>
          <div className="v">{me ? fmtNum(me.limitCredits) : '—'}</div>
        </div>
        <div>
          <div className="k">Your tier</div>
          <div className="v">{me?.tier || 'Guest'}</div>
        </div>
      </div>
      <div style={{ margin: '14px 0 6px' }} className="meter">
        <div style={{ width: `${pct}%` }} />
      </div>
      <div className="row muted" style={{ fontSize: 12 }}>
        <span className="grow">
          {me ? `${fmtNum(me.usedCredits, 1)} used · ${me.requestsToday} requests` : ''}
        </span>
        <span>Refills {me ? timeAgo(me.resetsAt) : ''} · 1 credit = ${cfg?.credits.usdPerCredit ?? 0.001} of model usage</span>
      </div>

      {me?.kind === 'guest' && (
        <div className="plan-cta" style={{ marginTop: 14 }}>
          <span className="grow">Connect a wallet to unlock holder tiers.</span>
          <button className="btn sm primary" onClick={() => app.set({ modal: 'wallet' })}>
            Connect
          </button>
        </div>
      )}
      {me?.nextTier && me.kind === 'wallet' && (
        <div className="plan-cta" style={{ marginTop: 14 }}>
          <span className="grow">
            Hold {fmtNum(me.nextTier.minTokens)} ${sym} to reach <b>{me.nextTier.name}</b> — {fmtNum(me.nextTier.dailyUsd / (cfg?.credits.usdPerCredit || 0.001))} credits/day.
          </span>
          <a className="btn sm sun" href={cfg?.token.buyUrl} target="_blank" rel="noreferrer">
            Buy ${sym}
          </a>
        </div>
      )}

      <h4 style={{ margin: '22px 0 8px', fontSize: 13 }}>Holder tiers</h4>
      <div className="tier-list">
        <div className={`tier-line${me?.tier === 'Guest' ? ' on' : ''}`}>
          <span className="grow">Guest · no wallet</span>
          <span className="muted">{fmtNum(cfg?.credits.guest.dailyCredits || 0)} credits/day</span>
        </div>
        {tiers.map((tr) => (
          <div key={tr.name} className={`tier-line${me?.tier === tr.name ? ' on' : ''}`}>
            <span className="grow">
              <b style={{ fontWeight: 600 }}>{tr.name}</b> · {tr.minTokens ? `${fmtNum(tr.minTokens)}+ $${sym}` : 'any wallet'}
            </span>
            <span className="muted">{fmtNum(tr.dailyCredits)} credits/day</span>
          </div>
        ))}
      </div>

      <h4 style={{ margin: '22px 0 8px', fontSize: 13 }}>Where credits come from</h4>
      <div className="row" style={{ flexWrap: 'wrap', gap: 6, fontSize: 12.5, color: 'var(--ink-2)' }}>
        <span className="pill">${sym} trades</span> <ArrowRight size={12} />
        <span className="pill">creator fees</span> <ArrowRight size={12} />
        <span className="pill sun">auto-claimed</span> <ArrowRight size={12} />
        <span className="pill">top-up wallet</span> <ArrowRight size={12} />
        <span className="pill sage">AI credits</span>
      </div>
      <div className="kv" style={{ marginTop: 12 }}>
        <div>
          <div className="k">Fees claimed</div>
          <div className="v">{t ? `${t.totalClaimedSol.toFixed(3)} SOL` : '—'}</div>
        </div>
        <div>
          <div className="k">Sent to top-up</div>
          <div className="v">{t ? `${t.totalSentSol.toFixed(3)} SOL` : '—'}</div>
        </div>
        <div>
          <div className="k">Waiting to claim</div>
          <div className="v">{t?.pendingSol != null ? `${t.pendingSol.toFixed(3)} SOL` : '—'}</div>
        </div>
      </div>
      <div className="row" style={{ marginTop: 12, justifyContent: 'space-between' }}>
        <span className="muted" style={{ fontSize: 12 }}>
          {t?.lastRunAt ? `Last claim run ${timeAgo(t.lastRunAt)}` : t?.enabled ? 'Claimer running' : 'Claimer not enabled yet'}
        </span>
        <a className="btn sm" href="/#treasury" onClick={closeModal}>
          Treasury <ExternalLink size={12} />
        </a>
      </div>
    </Modal>
  );
}
