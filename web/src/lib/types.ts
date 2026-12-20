export type FileMap = Record<string, string>;
export type Mode = 'agent' | 'ask' | 'plan';
export type View = 'code' | 'split' | 'preview';

export interface RouteInfo {
  tier: string;
  tierLabel: string;
  model: string;
  fallbacks?: string[];
  reason?: string;
  effort?: string;
  byok?: boolean;
  demo?: boolean;
}

export interface UsageInfo {
  model?: string;
  tokensIn: number;
  tokensOut: number;
  cached?: number;
  reasoningTokens?: number;
  costUsd: number;
  credits: number;
  remainingCredits?: number | null;
  byok?: boolean;
  demo?: boolean;
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface ToolUI {
  title: string;
  detail?: string;
  ok: boolean;
  diff?: { path: string; before: string; after: string };
  output?: string;
  added?: number;
  removed?: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'tool';
  content: string;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  name?: string;
  reasoning?: string;
  reasoning_details?: unknown[];
  meta?: {
    display?: string;
    mentions?: string[];
    images?: string[]; // data: URLs of pasted / dropped images
    checkpoint?: string;
    mode?: Mode;
    route?: RouteInfo;
    usage?: UsageInfo;
    error?: string;
    summary?: boolean;
    ui?: ToolUI;
    streaming?: boolean;
    startedAt?: number;
    finishedAt?: number;
  };
}

export interface Todo {
  text: string;
  status: 'pending' | 'in_progress' | 'done';
}

export interface Thread {
  id: string;
  title: string;
  createdAt: number;
  messages: ChatMessage[];
  todos: Todo[];
  usage: { credits: number; costUsd: number; tokensIn: number; tokensOut: number };
}

export interface Project {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  files: FileMap;
  threads: Thread[];
  activeThreadId: string;
  openTabs: string[];
  activeFile: string | null;
  linked?: boolean; // mirrored to a local folder
  share?: ShareInfo; // published link, if any
  changed?: string[]; // paths touched by the agent this session
}

export interface ShareInfo {
  id: string;
  token: string; // proves we own the share (sent to update / unpublish)
  url: string;
  publishedAt: number;
}

export interface ProjectMeta {
  id: string;
  name: string;
  updatedAt: number;
  linked?: boolean;
}

export interface Settings {
  theme: 'light' | 'dark' | 'system';
  byokKey: string;
  autoPreview: boolean;
  instructions: string;
  model: string;
  mode: Mode;
}

export interface ModelInfo {
  id: string;
  name: string;
  provider: string;
  badge?: string;
  blurb?: string;
  available?: boolean;
  context?: number | null;
  priceIn?: number | null;
  priceOut?: number | null;
}

export interface AutoTier {
  label: string;
  models: string[];
  maxTokens: number;
  effort: string;
}

export interface ModelsResp {
  auto: { id: 'auto'; name: string; tiers: Record<string, AutoTier> };
  flagships: ModelInfo[];
  all?: ModelInfo[];
}

export interface AppConfig {
  brand: { name: string; symbol: string };
  token: { mint: string; buyUrl: string };
  social?: { x?: string };
  /** Separate origin that runs user code (the preview). Null: none configured. */
  previewOrigin?: string | null;
  demo: boolean;
  allowAnyModel: boolean;
  credits: {
    guest: { name: string; dailyUsd: number; dailyCredits: number };
    tiers: { name: string; minTokens: number; dailyUsd: number; dailyCredits: number }[];
    usdPerCredit: number;
  };
}

export interface Me {
  kind: 'wallet' | 'guest';
  wallet: string | null;
  holdings: number;
  tier: string;
  nextTier: { name: string; minTokens: number; dailyUsd: number } | null;
  limitCredits: number;
  usedCredits: number;
  remainingCredits: number;
  requestsToday: number;
  resetsAt: string;
  platformPaused: boolean;
}

export interface Treasury {
  enabled: boolean;
  configured: boolean;
  mint: string | null;
  creator: string | null;
  topup: string | null;
  mode: string;
  graduated: boolean;
  pendingSol: number | null;
  totalClaimedSol: number;
  totalSentSol: number;
  awaitingSendSol: number;
  intervalMinutes: number;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastError: string | null;
  events: { type: 'claim' | 'send'; at: string; sol: number; sig?: string }[];
  openrouter: { totalUsd: number | null; usedUsd: number | null; remainingUsd: number | null } | null;
  platform: { requests: number; spentUsd: number; tokens: number; cachedTokens: number };
  note: string | null;
}

export interface LogEntry {
  level: 'log' | 'info' | 'warn' | 'error' | 'debug';
  text: string;
  at: number;
}
