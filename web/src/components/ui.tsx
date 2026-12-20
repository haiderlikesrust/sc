import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { app, useApp } from '../lib/store';

export function Logo({ size = 26, text = true, name }: { size?: number; text?: boolean; name?: string }) {
  const brand = useApp((s) => s.config?.brand.name) || name || 'Solcode';
  return (
    <span className="logo">
      <img className="logo-mark" src="/logo.svg" width={size} height={size} alt="" draggable={false} />
      {text && <span>{brand}</span>}
    </span>
  );
}

export function Modal({ title, onClose, children, wide, icon }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean; icon?: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal>
        <div className="modal-head">
          {icon}
          <h3 className="grow">{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

/** Popover menu anchored under its trigger. */
export function Popover({
  trigger,
  children,
  align = 'left',
  up = false,
  width,
  className,
}: {
  trigger: (open: boolean, toggle: () => void) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: 'left' | 'right';
  up?: boolean;
  width?: number;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  // Keep the menu on screen: shift it sideways if it would spill past an edge, and cap its height
  // to the room above/below the trigger (exposed as --menu-max for scrolling content).
  useLayoutEffect(() => {
    const el = menu.current;
    const anchor = ref.current;
    if (!open || !el || !anchor) return;
    // The menu is clipped by the nearest ancestor that hides overflow (studio panels do), not just
    // by the window, so fit it inside the intersection of the two.
    const clipBox = () => {
      let b = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
      for (let n = anchor.parentElement; n && n !== document.body; n = n.parentElement) {
        const cs = getComputedStyle(n);
        if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
          // A clipping (overflow: hidden) box is never meant to scroll, but the browser scrolls it anyway
          // to reveal a focused input that pokes out. Undo that, or every panel's content shifts sideways.
          const hides = (v: string) => v === 'hidden' || v === 'clip';
          if (hides(cs.overflowX) && n.scrollLeft) n.scrollLeft = 0;
          if (hides(cs.overflowY) && n.scrollTop) n.scrollTop = 0;
          const r = n.getBoundingClientRect();
          b = { left: Math.max(b.left, r.left), top: Math.max(b.top, r.top), right: Math.min(b.right, r.right), bottom: Math.min(b.bottom, r.bottom) };
          break;
        }
      }
      return b;
    };
    const fit = () => {
      el.style.transform = '';
      el.style.maxWidth = '';
      const pad = 6;
      const box = clipBox();
      el.style.maxWidth = `${Math.max(200, box.right - box.left - pad * 2)}px`;
      const r = el.getBoundingClientRect();
      let dx = 0;
      if (r.right > box.right - pad) dx = box.right - pad - r.right;
      if (r.left + dx < box.left + pad) dx = box.left + pad - r.left;
      if (dx) el.style.transform = `translateX(${Math.round(dx)}px)`;
      const a = anchor.getBoundingClientRect();
      const room = up ? a.top - 6 - (box.top + pad) : box.bottom - pad - (a.bottom + 6);
      el.style.setProperty('--menu-max', `${Math.max(160, Math.floor(room))}px`);
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [open, up]);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', h);
    document.addEventListener('keydown', k);
    return () => {
      document.removeEventListener('mousedown', h);
      document.removeEventListener('keydown', k);
    };
  }, [open]);
  return (
    <div ref={ref} style={{ position: 'relative', display: 'inline-flex' }}>
      {trigger(open, () => setOpen((o) => !o))}
      {open && (
        <div
          ref={menu}
          className={`menu${className ? ' ' + className : ''}`}
          style={{ [align]: 0, [up ? 'bottom' : 'top']: 'calc(100% + 6px)', width: width ? `min(${width}px, calc(100vw - 16px))` : undefined } as any}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind === 'error' ? 'error' : ''}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

export function Switch({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return <button className={`switch${on ? ' on' : ''}`} onClick={() => onChange(!on)} aria-pressed={on} />;
}

export const closeModal = () => app.set({ modal: null });

export function Avatar({ seed, size = 22 }: { seed: string; size?: number }) {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const a = h % 360;
  const b = (a + 40 + (h % 60)) % 360;
  return <span className="avatar" style={{ width: size, height: size, background: `linear-gradient(135deg, hsl(${a} 70% 78%), hsl(${b} 65% 62%))` }} />;
}

/** GitHub mark (lucide v1 dropped brand icons). */
export function Github({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M12 .5C5.65.5.5 5.65.5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.56v-2c-3.2.7-3.87-1.37-3.87-1.37-.53-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.7 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
    </svg>
  );
}

/** X (Twitter) mark. */
export function XLogo({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M18.9 1.2h3.68l-8.04 9.19L24 22.8h-7.41l-5.8-7.58-6.64 7.58H.47l8.6-9.83L0 1.2h7.6l5.24 6.93 6.06-6.93Zm-1.29 19.4h2.04L6.48 3.27H4.3L17.61 20.6Z" />
    </svg>
  );
}
