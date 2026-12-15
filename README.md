# LLM Pull Request Reviewer

**Live dashboard:** https://llm-pr-reviewer.onrender.com · **Example review:** [PR #1](https://github.com/Piyush-Pareek/LLM-PR-Reviewer/pull/1)

A GitHub bot that reviews pull requests with Google Gemini. Connect it to a repo, and whenever someone opens a PR
(or pushes new commits to one), the bot reads the code changes, asks Gemini for a review, and posts it as a comment
on the PR.

**Stack:** Node.js 18+ · Express · GitHub Webhooks + REST API · Gemini API · ngrok (local testing) · `node:test`

## Features

- **Webhook server:** one endpoint, `POST /webhook`, that GitHub calls on `pull_request` events
  (`opened`, `reopened`, `synchronize`, `ready_for_review`). Draft PRs and other events are ignored.
- **Diff → Gemini → PR comment:** fetches the PR's unified diff through the GitHub API, sends it to Gemini with a prompt
  asking for **bugs and risks** and **time/space complexity notes**, then posts the reply as a PR comment.
- **HMAC SHA-256 check:** GitHub signs every webhook with a shared secret. The server recomputes
  `HMAC-SHA256(secret, raw body)` and compares it to `X-Hub-Signature-256` with a constant-time comparison.
  Anything that doesn't match gets `401` and never reaches Gemini.

Extra details that make it usable on real repos:

- Replies `202 Accepted` right away and reviews in the background, because GitHub gives up on a webhook after
  10 seconds and an LLM call can take longer.
- One comment per PR: on new pushes the bot **edits its earlier comment** (found by a hidden HTML marker)
  instead of posting again.
- Skips lock files, minified bundles and binaries, and caps the diff size (`MAX_DIFF_CHARS`) file by file.
- The prompt tells Gemini to treat the PR text and diff as untrusted data, which lowers the risk of a PR author
  steering the review with hidden instructions (prompt injection). It doesn't make that impossible.

## Dashboard

Open **http://localhost:3000** while the server runs. A minimal, read-only page ([`public/index.html`](public/index.html))
that refreshes every few seconds:

- online status, Gemini model and uptime
- counts of reviews, posted comments and failures
- recent reviews with status (*Reviewing*, *Posted*, *Failed*…), a link to the PR and to the bot's comment, and the
  error message when a review fails
- the exact webhook settings to paste into GitHub

It reads from `GET /api/status` and `GET /api/reviews`. There's deliberately no button to trigger reviews from the
page: anyone who can reach the server could press it and spend your Gemini quota. History is kept in memory, so it
resets on restart.

<!-- Add a screenshot here, e.g. ![Dashboard](docs/dashboard.png) -->

## How it works

```
 GitHub ──(PR opened, signed with HMAC)──▶ POST /webhook
                                            │ 1. verify X-Hub-Signature-256  ── bad ──▶ 401
                                            │ 2. reply 202 immediately
                                            ▼
                         GET /repos/{o}/{r}/pulls/{n}  (Accept: v3.diff)  ──▶ diff
                                            │ 3. drop lock files / binaries, cap size
                                            ▼
                         Gemini generateContent(prompt + diff)  ──▶ review (Markdown)
                                            ▼
                         POST or PATCH issue comment on the PR   ──▶ 🤖 AI Code Review
```

| File | Role |
|---|---|
| `src/server.js` | Express app, `/webhook` route, signature check, event filtering |
| `src/verifySignature.js` | HMAC SHA-256 verification (`crypto.timingSafeEqual`) |
| `src/github.js` | GitHub REST: get diff, create/update the review comment |
| `src/gemini.js` | Prompt + Gemini REST call |
| `src/diff.js` | Split the diff per file, filter noise, enforce the size cap |
| `src/reviewPullRequest.js` | The pipeline: diff → Gemini → comment |
| `src/activity.js` | In-memory log of recent reviews for the dashboard |
| `public/index.html` | Dashboard page |

## Setup

### 1. Install and configure

```bash
npm install
cp .env.example .env
```

Fill in `.env`:

| Variable | Where to get it |
|---|---|
| `WEBHOOK_SECRET` | Any long random string: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `GITHUB_TOKEN` | GitHub → Settings → Developer settings → Fine-grained token, limited to your test repo. Permissions: **Pull requests: Read and write**, **Issues: Read and write** |
| `GEMINI_API_KEY` | [Google AI Studio](https://aistudio.google.com/apikey) |
| `GEMINI_MODEL` | Optional, default `gemini-2.5-flash` |

Never commit `.env` (it's in `.gitignore`).

### 2. Run locally and expose it with ngrok

```bash
npm start                 # dashboard + webhook on http://localhost:3000
ngrok http 3000           # copy the https://xxxx.ngrok-free.app URL
```

### 3. Add the webhook on GitHub

Repo → **Settings → Webhooks → Add webhook**

- Payload URL: `https://xxxx.ngrok-free.app/webhook`
- Content type: `application/json`
- Secret: the same `WEBHOOK_SECRET`
- Events: *Let me select individual events* → **Pull requests**

GitHub sends a `ping` straight away. The bot answers `pong`, and you'll see a green tick under *Recent Deliveries*.
Now open a PR, and the review comment appears within a few seconds.

To trigger a review without opening a new PR, send a signed fake event for an existing PR:

```bash
node scripts/send-test-webhook.js <owner> <repo> <prNumber>
```

## Deploy (Render, free)

The repo includes a [`render.yaml`](render.yaml) Blueprint: Render → **New → Blueprint** → pick this repo.
Render asks for `WEBHOOK_SECRET`, `GITHUB_TOKEN` and `GEMINI_API_KEY` (entered in Render, never committed).
Then set the GitHub webhook's Payload URL to `https://<your-service>.onrender.com/webhook`.

Free Render services sleep after ~15 minutes idle and take up to a minute to wake. GitHub stops waiting for a webhook
after 10 seconds, so the first PR event after a sleep can time out. Use *Redeliver* in the webhook's
*Recent Deliveries*, or open the dashboard first to wake the server.

## Tests

```bash
npm test
```

16 tests, no network needed (GitHub and Gemini are replaced by a fake `fetch`):

- signature check against the example from GitHub's docs, plus wrong secret / tampered body / missing header
- webhook routing: 401 on bad signature, `ping`, `202` + review for opened PRs, ignores drafts and closed PRs
- the pipeline: correct GitHub and Gemini calls, diff included in the prompt, comment posted, then updated on re-run
- Gemini errors are raised instead of posting an empty comment
- diff filtering and size cap
- dashboard: page and JSON endpoints, activity log statuses and size limit

CI runs `npm test` on every push (GitHub Actions).

## Limitations and next steps

- Posts one summary comment, not inline comments on specific lines (the GitHub *Reviews* API could do that).
- Very large PRs are reviewed partially (files beyond `MAX_DIFF_CHARS` are listed as skipped).
- The LLM can be wrong or miss bugs. It's an assistant to human review, not a replacement.
- Possible upgrades: package it as a GitHub App (per-repo installs instead of a personal token), add a queue so
  bursts of PRs are processed reliably, retry on Gemini rate limits.
