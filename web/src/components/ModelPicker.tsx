import { useMemo, useState } from 'react';
import { ChevronDown, Search, Sparkles, Check } from 'lucide-react';
import { loadAllModels } from '../lib/api';
import { updateSettings, useApp } from '../lib/store';
import type { ModelInfo } from '../lib/types';
import { fmtNum } from '../lib/util';
import { ProviderLogo } from '../lib/logos';
import { Popover } from './ui';

export function modelLabel(id: string | undefined | null, flagships?: ModelInfo[]) {
  if (!id) return '—'; // e.g. an Auto tier with no live models; must not crash the whole studio
  if (id === 'auto') return 'Auto';
  return flagships?.find((m) => m.id === id)?.name || id.split('/').pop() || id;
}

const price = (m: ModelInfo) => (m.priceIn != null && m.priceOut != null ? `$${trim(m.priceIn)} / $${trim(m.priceOut)}` : '');
const trim = (n: number) => (n >= 10 ? n.toFixed(0) : n >= 1 ? n.toFixed(2).replace(/\.?0+$/, '') : n.toFixed(2));

export function ModelPicker() {
  const models = useApp((s) => s.models);
  const current = useApp((s) => s.settings.model);
  const allowAny = useApp((s) => s.config?.allowAnyModel);
  const brand = useApp((s) => s.config?.brand.name) || 'Solcode';
  const [q, setQ] = useState('');
  const [loadingAll, setLoadingAll] = useState(false);

  const flagships = models?.flagships || [];
  const query = q.trim().toLowerCase();
  const filtered = useMemo(() => flagships.filter((m) => m.available !== false && (!query || `${m.name} ${m.provider} ${m.id}`.toLowerCase().includes(query))), [flagships, query]);
  const others = useMemo(() => {
    if (!query || !models?.all) return [];
    const flag = new Set(flagships.map((m) => m.id));
    return models.all.filter((m) => !flag.has(m.id) && `${m.name} ${m.id}`.toLowerCase().includes(query)).slice(0, 40);
  }, [models?.all, query, flagships]);

  const groups = useMemo(() => {
    const g = new Map<string, ModelInfo[]>();
    for (const m of filtered) g.set(m.provider, [...(g.get(m.provider) || []), m]);
    return [...g.entries()];
  }, [filtered]);

  const tiers = models?.auto.tiers;

  return (
    <Popover
      up
      width={380}
      className="menu-mp"
      trigger={(_o, toggle) => (
        <button className="chip-btn" onClick={toggle} title="Model">
          {current === 'auto' ? <Sparkles size={13} color="var(--sun)" /> : <ProviderLogo provider={flagships.find((m) => m.id === current)?.provider} id={current} size={14} bare />}
          <span className="ellipsis">{modelLabel(current, flagships)}</span>
          <ChevronDown size={12} color="var(--ink-3)" />
        </button>
      )}
    >
      {(close) => (
        <div className="mp">
          <div className="mp-search">
            <div className="row" style={{ position: 'relative' }}>
              <Search size={13} style={{ position: 'absolute', left: 10, color: 'var(--ink-3)' }} />
              <input
                className="input"
                style={{ paddingLeft: 30 }}
                placeholder={allowAny ? 'Search flagships or any OpenRouter model…' : 'Search models…'}
                value={q}
                ref={(el) => el?.focus({ preventScroll: true })}
                onChange={(e) => {
                  setQ(e.target.value);
                  if (allowAny && !models?.all && !loadingAll) {
                    setLoadingAll(true);
                    loadAllModels().finally(() => setLoadingAll(false));
                  }
                }}
              />
            </div>
          </div>
          <div className="mp-list">
            {!query && (
              <button className={`mp-item auto-item${current === 'auto' ? ' on' : ''}`} onClick={() => (updateSettings({ model: 'auto' }), close())}>
                <span className="prov-badge" style={{ background: 'linear-gradient(180deg,#f8b880,#ee8f56)' }}>
                  <Sparkles size={12} />
                </span>
                <div className="grow">
                  <div className="nm">
                    {brand} Auto <span className="pill sun" style={{ height: 18, fontSize: 10.5 }}>Recommended</span>
                  </div>
                  <div className="ds">Routes each step to the cheapest model that can nail it — escalates only when needed.</div>
                  {tiers && (
                    <div className="ds" style={{ marginTop: 6, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                      {Object.entries(tiers).map(([k, t]) => (
                        <span key={k}>
                          <b style={{ color: 'var(--ink-2)', fontWeight: 500 }}>{t.label}</b> {modelLabel(t.models[0], flagships).replace(/^Claude /, '')}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                {current === 'auto' && <Check size={14} />}
              </button>
            )}
            {groups.map(([prov, ms]) => (
              <div key={prov}>
                <div className="menu-label">{prov}</div>
                {ms.map((m) => (
                  <button key={m.id} className={`mp-item${current === m.id ? ' on' : ''}`} onClick={() => (updateSettings({ model: m.id }), close())}>
                    <ProviderLogo provider={m.provider} id={m.id} />
                    <div className="grow">
                      <div className="nm">
                        {m.name}
                        {m.badge && <span className="pill" style={{ height: 18, fontSize: 10.5 }}>{m.badge}</span>}
                      </div>
                      <div className="ds">{m.blurb}</div>
                    </div>
                    <div className="pr">
                      {price(m)}
                      {m.context ? <div>{fmtNum(m.context)} ctx</div> : null}
                    </div>
                  </button>
                ))}
              </div>
            ))}
            {query && (
              <>
                {loadingAll && <div className="menu-label">Loading all models…</div>}
                {others.length > 0 && <div className="menu-label">All OpenRouter models</div>}
                {others.map((m) => (
                  <button key={m.id} className={`mp-item${current === m.id ? ' on' : ''}`} onClick={() => (updateSettings({ model: m.id }), close())}>
                    <ProviderLogo provider={m.provider} id={m.id} />
                    <div className="grow">
                      <div className="nm">{m.name}</div>
                      <div className="ds mono">{m.id}</div>
                    </div>
                    <div className="pr">{price(m)}</div>
                  </button>
                ))}
                {!filtered.length && !others.length && !loadingAll && <div className="muted" style={{ padding: 12, fontSize: 12.5 }}>No models match “{q}”.</div>}
              </>
            )}
          </div>
          <div className="muted" style={{ padding: '8px 12px', borderTop: '1px solid var(--line)', fontSize: 11 }}>
            Prices per 1M tokens (input / output), billed at cost in credits.
          </div>
        </div>
      )}
    </Popover>
  );
}
