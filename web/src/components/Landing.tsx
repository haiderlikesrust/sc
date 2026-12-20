import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Sparkles, Bot, Eye, RotateCcw, HardDrive, Feather, Layers, Coins, Send, Zap, Copy, FileCode2, Palette, FolderOpen, Check, Loader2, ExternalLink } from 'lucide-react';
import { useApp, toast } from '../lib/store';
import { navigate } from '../lib/nav';
import { copy, fmtNum, shortAddr, timeAgo, TIER_COLORS } from '../lib/util';
import { ProviderLogo } from '../lib/logos';
import { Logo, XLogo } from './ui';
import { WalletButton } from './WalletButton';
import { modelLabel } from './ModelPicker';

export function Landing() {
  const cfg = useApp((s) => s.config);
  const models = useApp((s) => s.models);
  const t = useApp((s) => s.treasury);
  const [scrolled, setScrolled] = useState(false);
  const name = cfg?.brand.name || 'Solcode';
  const sym = cfg?.brand.symbol || 'SOLCODE';
  const xHandle = cfg?.social?.x || 'solcodepf';
  const xUrl = `https://x.com/${xHandle}`;
  const flagships = models?.flagships.filter((m) => m.available !== false) || [];

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    window.addEventListener('scroll', on, { passive: true });
    if (location.hash)
      setTimeout(() => {
        try {
          document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView({ behavior: 'smooth' });
        } catch {} // malformed hash: just don't scroll
      }, 300);
    return () => window.removeEventListener('scroll', on);
  }, []);
  useReveal([flagships.length, Boolean(models), Boolean(t)]);

  const open = () => navigate('/studio');

  return (
    <div
      className="landing"
      onMouseMove={(e) => {
        const card = (e.target as HTMLElement).closest<HTMLElement>('.feature, .tier-card, .stat');
        if (!card) return;
        const r = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${e.clientX - r.left}px`);
        card.style.setProperty('--my', `${e.clientY - r.top}px`);
      }}
    >
      <header className={`l-nav${scrolled ? ' scrolled' : ''}`}>
        <Logo />
        <nav>
          <a href="#features">Studio</a>
          <a href="#auto">Auto</a>
          <a href="#models">Models</a>
          <a href="#treasury">Treasury</a>
          <a href="#tiers">Tiers</a>
        </nav>
        <div className="grow" />
        <a className="icon-btn" href={xUrl} target="_blank" rel="noreferrer" title={`@${xHandle} on X`} aria-label={`@${xHandle} on X`}>
          <XLogo size={15} />
        </a>
        <WalletButton compact />
        <a className="btn sun" href={cfg?.token.buyUrl || 'https://pump.fun'} target="_blank" rel="noreferrer">
          Buy ${sym}
        </a>
        <button className="btn primary" onClick={open}>
          Open Studio <ArrowRight size={14} />
        </button>
      </header>

      <main>
        <section className="hero l-wrap">
          <SunScene />
          <h1>
            {['Ship', 'it', 'at', 'the', 'speed', 'of'].map((w, i) => (
              <span key={w} className="rise" style={{ animationDelay: `${120 + i * 70}ms` }}>
                {w}&nbsp;
              </span>
            ))}
            <span className="rise" style={{ animationDelay: '540ms' }}>
              <em>light</em>.
            </span>
          </h1>
          <p className="lede rise" style={{ animationDelay: '700ms' }}>
            A calm, in-browser coding agent — like Cursor, Codex and Claude Code, without the install. Every flagship model, one smart Auto router, funded by ${sym} creator fees.
          </p>
          <div className="hero-ctas rise" style={{ animationDelay: '820ms' }}>
            <button className="btn primary lg" onClick={open}>
              Start building — free <ArrowRight size={15} />
            </button>
            <a className="btn lg" href="#treasury">
              <Coins size={15} /> How ${sym} funds it
            </a>
          </div>
          {cfg?.token.mint && (
            <button className="ca-chip" onClick={() => (copy(cfg.token.mint), toast('Contract address copied'))} title="Copy contract address">
              CA {shortAddr(cfg.token.mint, 6)} <Copy size={12} />
            </button>
          )}
          <HeroShot />
        </section>

        <div className="marquee" id="models">
          <div className="marquee-track">
            {[...flagships, ...flagships].map((m, i) => (
              <span key={i} className="model-chip">
                <ProviderLogo provider={m.provider} id={m.id} size={15} bare />
                {m.name}
                <span className="muted" style={{ fontSize: 11.5 }}>
                  {m.provider}
                </span>
              </span>
            ))}
          </div>
        </div>

        <section className="section l-wrap" id="features">
          <div className="section-head">
            <span className="kicker">The studio</span>
            <h2>Everything you’d expect from a desktop agent. In a tab.</h2>
            <p>Open a folder, import a repo, or start from a blank page. Describe what you want — watch it get built, live.</p>
          </div>
          <div className="features">
            {[
              { i: Bot, h: 'Agent, Ask & Plan', p: 'An autonomous agent that reads, edits and verifies — or a read-only explainer, or a planner that writes the plan first.' },
              { i: Eye, h: 'Live preview, no install', p: 'TSX, React and npm imports run instantly in the browser. The agent checks the console and fixes its own errors.' },
              { i: RotateCcw, h: 'Diffs & checkpoints', p: 'Every edit shows a clean diff. Every message is a checkpoint — restore your whole project in one click.' },
              { i: HardDrive, h: 'Your real files', p: 'Open a local folder and edits save straight to disk. Or import any public GitHub repo, and export as .zip.' },
              { i: Sparkles, h: 'Ctrl K inline edits', p: 'Select code, say what to change, and get it rewritten in place. @-mention files to pull them into context.' },
              { i: Feather, h: 'Token-lean context', p: 'Surgical find-and-replace edits, ranged reads, prompt caching and auto-compaction keep every request small.' },
            ].map((f) => (
              <div key={f.h} className="feature">
                <div className="feature-ico">
                  <f.i size={18} />
                </div>
                <h4>{f.h}</h4>
                <p>{f.p}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="section l-wrap" id="auto">
          <div className="section-head">
            <span className="kicker">{name} Auto</span>
            <h2>The right model for every step.</h2>
            <p>Auto reads intent, size and how the last attempt went, then picks the cheapest flagship that can nail it. It escalates only when something fails, and never downgrades mid-task.</p>
          </div>
          <div className="auto-grid">
            {Object.entries(models?.auto.tiers || {}).map(([k, tier]) => (
              <div key={k} className="tier-card">
                <div className="bar" style={{ background: TIER_COLORS[k] }} />
                <h5>{tier.label}</h5>
                <div className="when">
                  {{ lite: 'Small edits, renames, styling, questions.', pro: 'Features, bug fixes, everyday agent work.', max: 'Architecture, refactors, gnarly debugging.', frontier: 'Only after repeated failures — the big guns.' }[k]}
                </div>
                <ol>
                  {tier.models.map((id, i) => (
                    <li key={id}>
                      <span>{i === 0 ? '●' : '↳'}</span>
                      {modelLabel(id, models?.flagships)}
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
          <div className="lean">
            <div>
              <b>Sticky routing</b>Same model through a task so prompt caches stay warm.
            </div>
            <div>
              <b>Prompt caching</b>Cache breakpoints for Claude and Gemini; automatic elsewhere.
            </div>
            <div>
              <b>Diff edits</b>Find-and-replace edits instead of rewriting whole files.
            </div>
            <div>
              <b>Auto-compaction</b>Old tool output is trimmed and long chats are summarized.
            </div>
          </div>
        </section>

        <section className="section l-wrap" id="flagships">
          <div className="section-head">
            <span className="kicker">Flagships</span>
            <h2>Every frontier lab, one picker.</h2>
            <p>Pick any model yourself whenever you like. Prices are per million tokens, billed at cost.</p>
          </div>
          <div className="features" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))' }}>
            {flagships.map((m) => (
              <div key={m.id} className="feature" style={{ padding: 18 }}>
                <div className="row" style={{ marginBottom: 8 }}>
                  <ProviderLogo provider={m.provider} id={m.id} size={26} />
                  <b className="grow" style={{ fontSize: 14 }}>
                    {m.name}
                  </b>
                  {m.badge && <span className="pill">{m.badge}</span>}
                </div>
                <p>{m.blurb}</p>
                <div className="row muted mono" style={{ fontSize: 11.5, marginTop: 10 }}>
                  {m.priceIn != null && (
                    <span>
                      ${m.priceIn} / ${m.priceOut}
                    </span>
                  )}
                  <span className="grow" />
                  {m.context && <span>{fmtNum(m.context)} ctx</span>}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="section l-wrap" id="treasury">
          <div className="section-head">
            <span className="kicker">Treasury</span>
            <h2>${sym} trades fund everyone’s AI.</h2>
            <p>Every trade of ${sym} on pump.fun pays a creator fee. {name} claims those fees automatically and sends them to the AI top-up wallet. Every number below is live and on-chain.</p>
          </div>
          <div className="flow">
            {[
              { i: Coins, h: 'Trade', p: `Every ${sym} buy & sell pays a creator fee` },
              { i: Layers, h: 'Claim', p: `Fees are auto-claimed every ${t?.intervalMinutes ?? 30} min` },
              { i: Send, h: 'Send', p: 'Claimed SOL goes straight to the top-up wallet' },
              { i: Zap, h: 'Build', p: 'Top-ups become daily AI credits for holders' },
            ].map((s) => (
              <div key={s.h} className="flow-step">
                <div className="n">
                  <s.i size={18} />
                </div>
                <h5>{s.h}</h5>
                <p>{s.p}</p>
              </div>
            ))}
          </div>
          <div className="stats">
            <Stat label="Creator fees claimed" value={t ? t.totalClaimedSol.toFixed(3) : '—'} unit="SOL" />
            <Stat label="Sent to AI top-up" value={t ? t.totalSentSol.toFixed(3) : '—'} unit="SOL" />
            <Stat label="Waiting to claim" value={t?.pendingSol != null ? t.pendingSol.toFixed(3) : '—'} unit="SOL" live={t?.enabled} />
            <Stat label="AI requests served" value={t ? fmtNum(t.platform.requests) : '—'} unit={t ? `${fmtNum(t.platform.tokens)} tokens` : ''} />
          </div>
          <div className="ledger">
            <div className="ledger-row">
              <span>Type</span>
              <span>Transaction</span>
              <span>Amount</span>
              <span>When</span>
            </div>
            {t?.events.length ? (
              t.events.map((e, i) => (
                <div key={i} className="ledger-row">
                  <span>
                    <span className={`pill ${e.type === 'claim' ? 'sun' : 'sage'}`}>{e.type === 'claim' ? 'Claimed' : 'Sent'}</span>
                  </span>
                  <a className="mono ellipsis" style={{ fontSize: 12, color: 'var(--ink-2)' }} href={`https://solscan.io/tx/${e.sig}`} target="_blank" rel="noreferrer">
                    {shortAddr(e.sig, 10)} <ExternalLink size={11} />
                  </a>
                  <span className="mono">{e.sol.toFixed(4)} SOL</span>
                  <span className="muted">{timeAgo(e.at)}</span>
                </div>
              ))
            ) : (
              <div className="ledger-row">
                <span />
                <span className="muted">{t?.enabled ? 'First claim will appear here.' : 'The claimer goes live at launch — transactions will appear here.'}</span>
                <span />
                <span />
              </div>
            )}
          </div>
          <div className="row muted" style={{ fontSize: 12, marginTop: 10, flexWrap: 'wrap', gap: 14 }}>
            {t?.creator && (
              <a href={`https://solscan.io/account/${t.creator}`} target="_blank" rel="noreferrer">
                Creator wallet {shortAddr(t.creator)} ↗
              </a>
            )}
            {t?.topup && <span>Top-up wallet {t.topup}</span>}
            {t?.lastRunAt && <span>Last run {timeAgo(t.lastRunAt)}</span>}
            {t?.mode === 'sharing' && <span>Fee-sharing distribution</span>}
          </div>
        </section>

        <section className="section l-wrap" id="tiers">
          <div className="section-head">
            <span className="kicker">Holder tiers</span>
            <h2>Hold more, build more.</h2>
            <p>Connect a wallet and sign a message — no transaction. Your daily credits scale with the ${sym} you hold, and refill at 00:00 UTC.</p>
          </div>
          <table className="tiers-table">
            <thead>
              <tr>
                <th>Tier</th>
                <th>You hold</th>
                <th>Daily credits</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Guest</td>
                <td className="muted">No wallet</td>
                <td>{fmtNum(cfg?.credits.guest.dailyCredits || 0)}</td>
              </tr>
              {cfg?.credits.tiers.map((tr) => (
                <tr key={tr.name}>
                  <td>
                    <b style={{ fontWeight: 600 }}>{tr.name}</b>
                  </td>
                  <td className="muted">{tr.minTokens ? `${fmtNum(tr.minTokens)}+ $${sym}` : 'Any connected wallet'}</td>
                  <td>{fmtNum(tr.dailyCredits)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted" style={{ fontSize: 12.5, textAlign: 'center', marginTop: 14 }}>
            1 credit = ${cfg?.credits.usdPerCredit ?? 0.001} of model usage at cost. Prefer your own key? Add an OpenRouter key in Settings.
          </p>
        </section>

        <section className="l-wrap">
          <div className="cta-band">
            <h2>Pull up a chair.</h2>
            <p className="muted" style={{ margin: '0 0 24px', fontSize: 15 }}>
              No install, no sign-up. Open the studio and describe what you want to build.
            </p>
            <div className="hero-ctas" style={{ marginTop: 0 }}>
              <button className="btn primary lg" onClick={open}>
                Open Studio <ArrowRight size={15} />
              </button>
              <a className="btn sun lg" href={cfg?.token.buyUrl || 'https://pump.fun'} target="_blank" rel="noreferrer">
                Buy ${sym}
              </a>
            </div>
          </div>
          <footer className="l-foot">
            <Logo size={22} />
            <span className="grow" />
            <span>Models via OpenRouter</span>
            <span>·</span>
            <span>Funded by ${sym}</span>
            <span>·</span>
            <a className="foot-link" href={xUrl} target="_blank" rel="noreferrer">
              <XLogo size={12} /> @{xHandle}
            </a>
          </footer>
        </section>
      </main>
    </div>
  );
}

const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Fade/rise sections in as they scroll into view, staggered within each group. */
function useReveal(deps: unknown[]) {
  useEffect(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>('.landing .section-head, .landing .feature, .landing .tier-card, .landing .lean > div, .landing .flow-step, .landing .stat, .landing .ledger, .landing .tiers-table, .landing .cta-band, .landing .marquee'));
    if (reducedMotion()) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting) {
            e.target.classList.add('in');
            io.unobserve(e.target);
          }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
    );
    for (const el of els) {
      if (el.classList.contains('in')) continue;
      const sibs = Array.from(el.parentElement?.children || []);
      el.style.animationDelay = `${Math.min(6, sibs.indexOf(el)) * 70}ms`;
      el.classList.add('reveal');
      io.observe(el);
    }
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/** A warm sun rising behind the product window, slow light rays, and drifting dust motes. */
function SunScene() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current;
    if (!c || reducedMotion()) return;
    const ctx = c.getContext('2d')!;
    let w = 0;
    let h = 0;
    let raf = 0;
    let mx = 0;
    let my = 0;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const resize = () => {
      w = c.clientWidth;
      h = c.clientHeight;
      c.width = w * dpr;
      c.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const motes = Array.from({ length: 70 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.6 + Math.random() * 2.2,
      s: 0.02 + Math.random() * 0.06,
      p: Math.random() * Math.PI * 2,
      d: 0.3 + Math.random() * 0.7, // depth for parallax
    }));
    const onMove = (e: MouseEvent) => {
      mx = e.clientX / window.innerWidth - 0.5;
      my = e.clientY / window.innerHeight - 0.5;
    };
    window.addEventListener('mousemove', onMove, { passive: true });
    window.addEventListener('resize', resize);
    const dark = () => document.documentElement.dataset.theme === 'dark';
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(50, now - last) / 1000;
      last = now;
      ctx.clearRect(0, 0, w, h);
      const tone = dark() ? '255, 190, 130' : '236, 150, 90';
      for (const m of motes) {
        m.y -= m.s * dt * 0.25;
        m.p += dt * (0.6 + m.d);
        if (m.y < -0.05) {
          m.y = 1.05;
          m.x = Math.random();
        }
        const x = m.x * w + Math.sin(m.p) * 14 * m.d + mx * 30 * m.d;
        const y = m.y * h + my * 20 * m.d;
        // brighter near the sun (lower centre)
        const near = Math.max(0, 1 - Math.hypot((x - w / 2) / (w * 0.45), (y - h * 0.72) / (h * 0.6)));
        const a = (0.15 + 0.55 * near) * (0.6 + 0.4 * Math.sin(m.p * 1.7));
        const g = ctx.createRadialGradient(x, y, 0, x, y, m.r * 3);
        g.addColorStop(0, `rgba(${tone}, ${a})`);
        g.addColorStop(1, `rgba(${tone}, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, m.r * 3, 0, Math.PI * 2);
        ctx.fill();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('resize', resize);
    };
  }, []);
  return (
    <div className="sun-scene" aria-hidden>
      <div className="sun-rays" />
      <div className="sun-orb" />
      <div className="sun-core" />
      <canvas ref={canvas} className="motes" />
    </div>
  );
}

function CountUp({ value }: { value: string }) {
  const target = parseFloat(value.replace(/[^\d.-]/g, ''));
  const decimals = (value.split('.')[1] || '').replace(/\D.*$/, '').length;
  const suffix = value.match(/[a-zA-Z]+$/)?.[0] || '';
  const [shown, setShown] = useState(Number.isFinite(target) && !reducedMotion() ? 0 : target);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!Number.isFinite(target) || reducedMotion()) return setShown(target);
    let raf = 0;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      const t0 = performance.now();
      const step = (now: number) => {
        const k = Math.min(1, (now - t0) / 1400);
        setShown(target * (1 - Math.pow(1 - k, 3)));
        if (k < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    });
    if (ref.current) io.observe(ref.current);
    return () => (io.disconnect(), cancelAnimationFrame(raf));
  }, [target]);
  if (!Number.isFinite(target)) return <span>{value}</span>;
  return <span ref={ref}>{shown.toFixed(decimals) + suffix}</span>;
}

function Stat({ label, value, unit, live }: { label: string; value: string; unit?: string; live?: boolean }) {
  return (
    <div className="stat">
      <div className="label">
        {live && <span className="dot live-dot" style={{ color: 'var(--sage)' }} />}
        {label}
      </div>
      <div className="value">
        <CountUp value={value} />
        {unit && <small>{unit}</small>}
      </div>
    </div>
  );
}

// ── animated product demo ────────────────────────────────────
type Seg = [cls: string, text: string];
const CODE: Seg[][] = [
  [['k', 'export function '], ['f', 'Timer'], ['', '() {']],
  [['', '  '], ['k', 'const '], ['', '[left, setLeft] = '], ['f', 'useState'], ['', '('], ['s', '25 * 60'], ['', ');']],
  [['', '  '], ['k', 'const '], ['', '[on, setOn] = '], ['f', 'useState'], ['', '('], ['k', 'false'], ['', ');']],
  [['', '']],
  [['', '  '], ['f', 'useEffect'], ['', '(() => {']],
  [['', '    '], ['k', 'if '], ['', '(!on) '], ['k', 'return'], ['', ';']],
  [['', '    '], ['k', 'const '], ['', 'id = '], ['f', 'setInterval'], ['', '(() =>']],
  [['', '      '], ['f', 'setLeft'], ['', '((s) => '], ['f', 'Math.max'], ['', '('], ['s', '0'], ['', ', s - '], ['s', '1'], ['', ')), '], ['s', '1000'], ['', ');']],
  [['', '    '], ['k', 'return '], ['', '() => '], ['f', 'clearInterval'], ['', '(id);']],
  [['', '  }, [on]);']],
  [['', '']],
  [['c', '  // a soft ring that drains as time passes']],
  [['', '  '], ['k', 'return '], ['', '<'], ['f', 'Ring '], ['', 'value={left / '], ['s', '1500'], ['', '} />;']],
  [['', '}']],
];
const CODE_LEN = CODE.reduce((n, l) => n + l.reduce((m, [, t]) => m + t.length, 0) + 1, 0);
const FINAL = 'Your timer is live — start, pause and reset, with a gentle chime at zero.';
const LOOP = 15000;
const T = { user: 300, think: 900, route: 1500, write: 2000, typed: 6200, edit: 6300, editDone: 7000, check: 7100, preview: 7800, checkDone: 8400, final: 8700 };

function useLoopClock(period: number) {
  const [t, setT] = useState(reducedMotion() ? T.final + 3000 : 0);
  useEffect(() => {
    if (reducedMotion()) return;
    let raf = 0;
    let t0 = performance.now();
    let lastSet = 0;
    const step = (now: number) => {
      if (now - lastSet > 33) {
        lastSet = now;
        const e = now - t0;
        if (e > period) t0 = now;
        setT(Math.min(e, period));
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [period]);
  return t;
}

function TypedCode({ chars }: { chars: number }) {
  let left = chars;
  return (
    <div className="shot-code">
      {CODE.map((line, i) => {
        if (left <= 0) return null;
        const out = line.map(([cls, text], j) => {
          const part = text.slice(0, Math.max(0, left));
          left -= text.length;
          return part ? (
            <span key={j} className={cls}>
              {part}
            </span>
          ) : null;
        });
        left -= 1;
        return (
          <div key={i} className={`code-line${left <= 0 && left > -2 ? " typing" : ""}`}>
            <span className="ln">{i + 1}</span>
            {out}
            {left <= 0 && left > -2 && <span className="caret" />}
          </div>
        );
      })}
    </div>
  );
}

function MiniPreview({ t }: { t: number }) {
  const secs = Math.max(0, 25 * 60 - Math.floor((t - T.preview) / 450));
  const k = 1 - (25 * 60 - secs) / 60;
  const r = 52;
  const c = 2 * Math.PI * r;
  return (
    <div className="mini-preview pop-in">
      <svg width="132" height="132" viewBox="0 0 132 132">
        <defs>
          <linearGradient id="mp-g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ffc48a" />
            <stop offset="1" stopColor="#ec8a55" />
          </linearGradient>
        </defs>
        <circle cx="66" cy="66" r={r} fill="none" stroke="var(--surface-3)" strokeWidth="9" />
        <circle cx="66" cy="66" r={r} fill="none" stroke="url(#mp-g)" strokeWidth="9" strokeLinecap="round" strokeDasharray={`${c * Math.max(0.05, k)} ${c}`} transform="rotate(-90 66 66)" />
      </svg>
      <div className="mp-time">
        {String(Math.floor(secs / 60)).padStart(2, '0')}:{String(secs % 60).padStart(2, '0')}
      </div>
      <div className="mp-label">Focus</div>
      <div className="mp-btns">
        <span className="on">Pause</span>
        <span>Reset</span>
      </div>
    </div>
  );
}

function Step({ show, done, children }: { show: boolean; done: boolean; children: React.ReactNode }) {
  if (!show) return null;
  return (
    <div className="t pop-in">
      {done ? <Check size={13} color="var(--sage)" /> : <Loader2 size={13} className="spin" color="var(--sun)" />}
      {children}
    </div>
  );
}

function HeroShot() {
  const t = useLoopClock(LOOP);
  const chars = Math.round(Math.max(0, Math.min(1, (t - T.write) / (T.typed - T.write))) * CODE_LEN);
  const showPreview = t >= T.preview;
  const finalChars = Math.round(Math.max(0, Math.min(1, (t - T.final) / 1800)) * FINAL.length);
  const added = Math.round((chars / CODE_LEN) * 14);

  return (
    <div className="hero-shot rise" style={{ animationDelay: '960ms' }}>
      <div className="shot-chrome">
        <span />
        <span />
        <span />
        <div className="shot-url">solcode.dev/studio</div>
      </div>
      <div className="shot">
        <div className="pane">
          <div className="shot-bar">Files</div>
          <div className="shot-files">
            <div>
              <FolderOpen size={13} color="var(--sun)" /> src
            </div>
            {t >= T.write && (
              <div className={`pop-in ${showPreview ? '' : 'on'}`} style={{ paddingLeft: 22 }}>
                <FileCode2 size={13} color="#7b97c4" /> Timer.tsx <span className="dot" style={{ color: 'var(--sun)', marginLeft: 'auto' }} />
              </div>
            )}
            <div style={{ paddingLeft: 22 }} className={t >= T.edit && t < T.preview ? 'on' : ''}>
              <FileCode2 size={13} color="#7b97c4" /> App.tsx
            </div>
            <div style={{ paddingLeft: 22 }}>
              <Palette size={13} color="#9d8ac7" /> styles.css
            </div>
            <div>
              <FileCode2 size={13} color="#d8735f" /> index.html
            </div>
          </div>
        </div>
        <div className="pane">
          <div className="shot-bar">
            <span className={`pill${showPreview ? '' : ' active-tab'}`} style={{ height: 20 }}>
              Timer.tsx
            </span>
            <span className={`pill${showPreview ? ' active-tab' : ''}`} style={{ height: 20 }}>
              <Eye size={11} /> Preview
            </span>
            <span className="grow" />
            {chars > 0 && (
              <span className="pill sage" style={{ height: 20 }}>
                +{added} −0
              </span>
            )}
          </div>
          {showPreview ? (
            <div className="shot-preview">
              <MiniPreview t={t} />
            </div>
          ) : chars > 0 ? (
            <TypedCode chars={chars} />
          ) : (
            <div className="shot-empty">
              <Logo size={30} text={false} />
            </div>
          )}
        </div>
        <div className="pane chatpane">
          <div className="shot-bar">Pomodoro timer</div>
          <div className="shot-chat">
            {t >= T.user && <div className="u pop-in">Build a pomodoro timer with a soft, minimal UI</div>}
            {t >= T.think && t < T.route && (
              <div className="t pop-in">
                <span className="sun-loader" /> <span className="shimmer">Thinking…</span>
              </div>
            )}
            {t >= T.route && (
              <div className="t pop-in">
                <span className="tier-dot" style={{ background: TIER_COLORS.pro }} /> Auto · Pro → <ProviderLogo provider="Anthropic" size={13} bare /> <b>Claude Sonnet 5.5</b>
              </div>
            )}
            <Step show={t >= T.write} done={t >= T.typed}>
              {t >= T.typed ? 'Created' : 'Writing'} <b>src/Timer.tsx</b>
            </Step>
            <Step show={t >= T.edit} done={t >= T.editDone}>
              {t >= T.editDone ? 'Edited' : 'Editing'} <b>src/App.tsx</b> {t >= T.editDone && <span style={{ color: 'var(--sage)' }}>+6</span>}
            </Step>
            <Step show={t >= T.check} done={t >= T.checkDone}>
              Checked preview {t >= T.checkDone && <>· <b>no errors</b></>}
            </Step>
            {t >= T.final && (
              <div className="pop-in" style={{ color: 'var(--ink-2)', lineHeight: 1.55 }}>
                {FINAL.slice(0, finalChars)}
                {finalChars < FINAL.length && <span className="caret" />}
              </div>
            )}
            {t >= T.final + 2200 && (
              <div className="t pop-in" style={{ fontSize: 11.5 }}>
                1.8k in · 2.1k cached · 640 out · 4.2 credits
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
