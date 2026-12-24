**English** | [Русский](README.ru.md)

# Recap & Tasks

Recap & Tasks turns a pasted or uploaded meeting transcript into a short, faithful summary and a list of concrete tasks. A task shows an owner or deadline only when the transcript explicitly states one.

![Recap & Tasks workspace](docs/images/workspace.png)

## How it works

You paste a transcript (or upload a `.txt`/`.md` file), pick an output language (Auto, English, or Russian), and click `Summarize`. The backend checks the input in the per-user cache; on a cache miss it calls OpenCode's OpenAI-compatible Chat Completions API once with a fixed server-side model (`OPENCODE_MODEL`) and a prompt that forbids invented tasks, owners, or deadlines.

The response is parsed, validated, and normalized into a summary and tasks, then cached in PostgreSQL for that user. Identical requests return the cached result without calling the AI again. Accounts, sessions, a per-user request quota, and an optional encrypted personal OpenCode API key in Settings are included.

## Run locally

Prerequisites: Node.js 24.9+ and Docker (or a local PostgreSQL 16 server).

```bash
docker compose up -d
cp .env.example .env
```

Edit `.env`:

- Set `ENCRYPTION_KEY` to a base64-encoded 32-byte key:
  `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
- For offline development, set `AI_MOCK_MODE=true`.
- For real summaries, leave `AI_MOCK_MODE=false` and set `OPENCODE_API_KEY` (or add your own key in Settings after registering).

Then install dependencies and start the app:

```bash
npm install
npm run dev
```

Open <http://localhost:5173>. Database migrations run automatically when the backend starts. Run checks with:

```bash
npm run typecheck
npm test          # requires Docker PostgreSQL; AI calls are mocked
npm run build
```

## Deploy to Vercel

The app deploys as one Vercel project from the repository root: the React SPA plus one NestJS serverless function serving `/api`.

1. Create a PostgreSQL database (for example Neon or Vercel Postgres).
2. Import this repository into Vercel with the root directory set to `./` (Node.js 24.x). Build and routing configuration is already in [`vercel.json`](vercel.json) and [`scripts/build-vercel-output.mjs`](scripts/build-vercel-output.mjs).
3. Set the production environment variables:
   - `DATABASE_URL` — pooled PostgreSQL connection string
   - `DIRECT_URL` — direct (non-pooled) connection string, used for startup migrations
   - `ENCRYPTION_KEY` — base64-encoded 32-byte key (keep it stable)
   - `NODE_ENV=production`, `AI_MOCK_MODE=false`
   - `OPENCODE_API_KEY` (optional if users add their own keys in Settings) and `OPENCODE_MODEL`
4. Deploy. Migrations run automatically on cold start; verify `https://<your-app>/api/health`.

## Other info

For all environment variables, the full Vercel runbook, prompt design, limitations, and technical decisions, see the [developer guide](docs/developer-guide.md). Related docs: [binding specification](spec/meeting-summary.spec.md), [implementation plan](docs/implementation-plan.md), [project rules](AGENTS.md).
