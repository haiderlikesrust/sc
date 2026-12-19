// Tiny durable JSON store. Debounced atomic writes; good for a single-node deployment.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'db.json');

const empty = () => ({
  usage: {}, // key -> { day, usd, requests }
  global: { day: '', usd: 0, requests: 0 },
  totals: { requests: 0, usd: 0, tokensIn: 0, tokensOut: 0, cachedTokens: 0 },
  models: {}, // model id -> requests (for "most used" stats)
  treasury: {
    totalClaimedLamports: 0,
    totalSentLamports: 0,
    pendingSendLamports: 0,
    events: [], // { type: 'claim'|'send'|'error'|'skip', at, lamports?, sig?, note? }
    lastRunAt: null,
    lastError: null,
  },
});

let db = empty();
try {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(FILE)) db = { ...empty(), ...JSON.parse(fs.readFileSync(FILE, 'utf8')) };
  db.treasury = { ...empty().treasury, ...db.treasury };
  db.totals = { ...empty().totals, ...db.totals };
} catch (e) {
  console.error('[store] could not read db.json, starting fresh:', e.message);
  db = empty();
}

let timer = null;
function flush() {
  timer = null;
  const tmp = FILE + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, FILE);
  } catch (e) {
    console.error('[store] write failed:', e.message);
  }
}

export const store = {
  get data() {
    return db;
  },
  save() {
    if (!timer) timer = setTimeout(flush, 500);
  },
  flushNow() {
    if (timer) clearTimeout(timer);
    flush();
  },
};

process.on('exit', () => store.flushNow());
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    store.flushNow();
    process.exit(0);
  });
}

export const today = () => new Date().toISOString().slice(0, 10);
