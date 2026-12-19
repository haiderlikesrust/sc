import { useSyncExternalStore } from 'react';
import type { AppConfig, LogEntry, Me, ModelsResp, Project, ProjectMeta, Settings, Treasury, View } from './types';

export interface Toast {
  id: number;
  text: string;
  kind?: 'error' | 'info';
}

export interface AppState {
  config: AppConfig | null;
  models: ModelsResp | null;
  me: Me | null;
  treasury: Treasury | null;
  settings: Settings;
  projects: ProjectMeta[];
  project: Project | null;
  running: boolean;
  view: View;
  logs: LogEntry[];
  previewUrl: string | null;
  previewNonce: number;
  toasts: Toast[];
  modal: null | 'credits' | 'settings' | 'github' | 'wallet' | 'templates';
  showConsole: boolean;
  sideOpen: boolean;
}

const SETTINGS_KEY = 'solcode:settings';
const defaults: Settings = { theme: 'light', byokKey: '', autoPreview: true, instructions: '', model: 'auto', mode: 'agent' };

function loadSettings(): Settings {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
  } catch {
    return defaults;
  }
}

let state: AppState = {
  config: null,
  models: null,
  me: null,
  treasury: null,
  settings: loadSettings(),
  projects: [],
  project: null,
  running: false,
  view: 'split',
  logs: [],
  previewUrl: null,
  previewNonce: 0,
  toasts: [],
  modal: null,
  showConsole: false,
  sideOpen: true,
};

const subs = new Set<() => void>();

export const app = {
  get: () => state,
  set(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) {
    const p = typeof patch === 'function' ? patch(state) : patch;
    state = { ...state, ...p };
    if (p.settings) localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
    subs.forEach((f) => f());
  },
  subscribe(fn: () => void) {
    subs.add(fn);
    return () => subs.delete(fn);
  },
};

export function useApp<T>(sel: (s: AppState) => T): T {
  return useSyncExternalStore(app.subscribe, () => sel(state));
}

let toastId = 0;
export function toast(text: string, kind: 'error' | 'info' = 'info', ms = 3200) {
  const id = ++toastId;
  app.set((s) => ({ toasts: [...s.toasts, { id, text, kind }] }));
  setTimeout(() => app.set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), ms);
}

export function updateSettings(p: Partial<Settings>) {
  app.set((s) => ({ settings: { ...s.settings, ...p } }));
  if (p.theme) applyTheme(p.theme);
}

export function applyTheme(t: Settings['theme']) {
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
