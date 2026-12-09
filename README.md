# Agentic Code Reviewer

Reviews a git repository with static rules and Gemini-powered agents, verifies the findings,
proposes fixes, and lets you ask questions about the results.

## Run locally

Requires Node 24 and git.

```bash
cp .env.example .env.local   # add GEMINI_API_KEY
npm install
npm run dev
```

Checks: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.

## Deploy

One server (or container) with a persistent disk, behind an HTTPS reverse proxy.

```bash
docker build -t code-reviewer .
docker run -d -p 127.0.0.1:3000:3000 -v reviewer-data:/data \
  -e APP_PASSWORD='choose-a-long-password' -e GEMINI_API_KEY='...' code-reviewer
```

Settings are listed in [.env.example](.env.example). In production the server refuses requests until
`APP_PASSWORD` is set. API clients can send it as `Authorization: Bearer <password>`.
`/api/health` is public.

Your reverse proxy should set `Host` (or `X-Forwarded-Host`) and `X-Forwarded-Proto`, and should not
buffer responses, so that chat answers stream.

## What is protected

- Sign-in with a shared password, and team-wide rate limits on actions that call the model.
- Remote repositories must be public HTTPS addresses.
- Local folders are off in production unless listed in `ALLOWED_LOCAL_ROOTS`. Applying fixes there runs
  that project's own TypeScript compiler, so only list folders you trust.
- Credential files and recognisable secrets are withheld from the model. Detection is pattern-based
  and cannot catch everything.

## Limits

- Single instance only: rate limits and running jobs live in the server process.
- Jobs running during a restart are marked failed and must be started again.
- The database contains reviewed source code. Protect and back up `DATA_DIR`.
- Host names are checked before cloning, but not pinned, so also block outbound access to your internal
  network at the firewall.
