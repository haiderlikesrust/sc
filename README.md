# Solcode

An in-browser AI coding studio, like Cursor, Codex or Claude Code without the install. It offers every flagship model through OpenRouter, plus **Solcode Auto**, a router that picks the cheapest model likely to get each task right. Platform credits are funded by pump.fun creator fees from the **$SOLCODE** token.

- **Studio:** agent, ask and plan modes, a Monaco editor, file tree, live preview with npm imports, and checkpoints. Projects are stored in the browser (IndexedDB) or a local folder (File System Access API).
- **Credits:** wallet sign-in (message signature only, no transaction). Daily allowances are based on how much $SOLCODE a wallet holds, with a small allowance for guests.
- **Treasury:** an optional worker claims pump.fun creator fees and forwards them to your top-up address (for example SolCard).

## Run locally

```bash
npm install
cp .env.example .env    # fill in what you need; everything is optional for a demo
npm run dev             # web on http://localhost:5173, API on :8787
```

Without `OPENROUTER_API_KEY` the studio runs in demo mode with a scripted agent.

## Deploy on Dokploy

The repo includes a `Dockerfile`. One container serves the web app and the API on port **8787**.

1. **Create the app.** In Dokploy, open a project and choose **Create Service → Application**.
2. **Source.** Choose the **GitHub** provider (or **Git** with the repo URL), pick this repo and the `main` branch.
3. **Build type.** Choose **Dockerfile** and leave the path as `Dockerfile`.
4. **Environment.** Paste your variables (see the table below). Don't commit a `.env` file.
5. **Persistent data.** Under **Advanced → Volumes**, add a **volume mount** with any name (for example `solcode-data`) and mount path **`/app/data`**. Without it, credits, usage and treasury history reset on every deploy.
6. **Domain.** Under **Domains**, add your domain with container port **8787**, HTTPS on and the Let's Encrypt certificate. HTTPS is required: wallet sign-in and the live preview (a service worker) don't work over plain HTTP.
7. **Deploy.** Then open `https://your-domain/api/health`; it should return `{"ok":true}`.

Run **one replica only**. The data store is a single JSON file, and the treasury worker must not run twice.

### Environment variables

| Variable | Needed | What it does |
| --- | --- | --- |
| `OPENROUTER_API_KEY` | For real models | Platform key that pays for requests. Without it: demo mode. |
| `PUBLIC_URL` | Yes | Your https address, e.g. `https://solcode.dev`. Used in the sign-in message. |
| `SESSION_SECRET` | Yes | Long random string that signs wallet sessions. Without it, everyone is signed out on each restart. Generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. |
| `TOKEN_MINT` | After launch | Your pump.fun token address. Enables holder tiers and the Buy link. |
| `GLOBAL_DAILY_BUDGET_USD` | Recommended | Hard cap on total platform spend per UTC day. Default 25. |
| `GUEST_DAILY_USD`, `HOLDER_TIERS`, `CREDIT_MARKUP`, `ALLOW_ANY_MODEL` | Optional | Allowances and pricing. See `.env.example`. |
| `ADMIN_TOKEN` | Optional | Lets you trigger a treasury run: `POST /api/treasury/run` with header `x-admin-token`. |
| `TRUST_PROXY` | Optional | Defaults to `1` in production, which is right behind Dokploy's Traefik. |

Treasury variables (`CREATOR_PRIVATE_KEY`, `TOPUP_ADDRESS`, `CLAIM_ENABLED` and the rest) are explained below and in `.env.example`.

## Treasury: claim creator fees and forward them

When `CLAIM_ENABLED=true`, the server checks the creator fee vaults every `CLAIM_INTERVAL_MINUTES`. It claims when at least `MIN_CLAIM_SOL` is waiting and sends it to `TOPUP_ADDRESS`, always keeping `RESERVE_SOL` for fees.

To stay safe:

- **Use a dedicated creator wallet** that holds nothing but fees and a little SOL for gas. Its key (`CREATOR_PRIVATE_KEY`) is server-side only. Set it only in Dokploy's environment.
- **Leave `CLAIM_ENABLED=false` until a dry run looks right.** Locally, with the same variables in `.env`, run:

  ```bash
  npm run claim:dry   # builds and simulates the claim and transfer, sends nothing
  ```

- `SWEEP_MODE=claimed` (the default) forwards only what was just claimed. `all` sweeps everything above the reserve.
- SolCard tops up in SOL here. If your card needs USDC, a swap step would have to be added.
- Use a paid RPC (`SOLANA_RPC_URL`) for reliability. The public mainnet endpoint rate-limits.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Web (Vite) and API with auto-reload |
| `npm run build` | Build the web app into `dist/` |
| `npm start` | Production server: API plus the built app |
| `npm run claim:dry` | Treasury dry run |
| `npm run claim` | Run one real claim-and-send cycle |
| `npm run typecheck` | Type-check the web app |

## Notes

- The preview runs user code on the same origin, under `/preview/`. Only open projects you trust.
- Users can bring their own OpenRouter key in Settings; their requests then don't use platform credits.
