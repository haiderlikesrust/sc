import { Settings as Cog, KeyRound } from 'lucide-react';
import { toast, updateSettings, useApp } from '../lib/store';
import { idb } from '../lib/idb';
import { Modal, Switch, closeModal } from './ui';

export function SettingsModal() {
  const s = useApp((st) => st.settings);
  return (
    <Modal title="Settings" onClose={closeModal} icon={<Cog size={18} />}>
      <div className="field">
        <label>Theme</label>
        <div className="seg" style={{ alignSelf: 'flex-start' }}>
          {(['light', 'dark', 'system'] as const).map((t) => (
            <button key={t} className={s.theme === t ? 'on' : ''} onClick={() => updateSettings({ theme: t })} style={{ textTransform: 'capitalize' }}>
              {t}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <div className="row">
          <label className="grow">Auto-refresh preview</label>
          <Switch on={s.autoPreview} onChange={(v) => updateSettings({ autoPreview: v })} />
        </div>
        <span className="hint">Rebuild the live preview as files change.</span>
      </div>
      <div className="field">
        <label>Custom instructions</label>
        <textarea className="input" rows={4} placeholder="e.g. Prefer TypeScript. Use Tailwind-free CSS. Keep components under 150 lines." value={s.instructions} onChange={(e) => updateSettings({ instructions: e.target.value })} />
        <span className="hint">Sent to the agent with every request (in addition to AGENTS.md).</span>
      </div>
      <div className="field">
        <label className="row" style={{ gap: 6 }}>
          <KeyRound size={13} /> Your own OpenRouter key (optional)
        </label>
        <input className="input mono" type="password" placeholder="sk-or-…" value={s.byokKey} onChange={(e) => updateSettings({ byokKey: e.target.value.trim() })} />
        <span className="hint">Bypasses platform credits — usage is billed to your OpenRouter account. Stored only in this browser and forwarded per request, never saved on the server.</span>
      </div>
      <div className="divider" />
      <div className="row" style={{ marginTop: 12 }}>
        <span className="grow muted" style={{ fontSize: 12.5 }}>
          Projects and chats live in this browser (IndexedDB).
        </span>
        <button
          className="btn sm"
          style={{ color: 'var(--rose)' }}
          onClick={async () => {
            if (!confirm('Delete ALL local projects, chats and settings from this browser? This cannot be undone.')) return;
            for (const k of await idb.keys()) await idb.del(String(k));
            localStorage.clear();
            toast('Local data cleared');
            setTimeout(() => location.reload(), 600);
          }}
        >
          Reset local data
        </button>
      </div>
    </Modal>
  );
}
