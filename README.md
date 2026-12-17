# LendLoop

**Borrow what you need. Lend what you don't.**

A neighbourhood tool-lending board. Neighbours list tools, request to borrow them for a date range, and get notified automatically. n8n handles request notifications and daily overdue reminders.

**Stack:** Next.js 16 (App Router) · Clerk · Convex · n8n · TypeScript · Tailwind CSS

---

## Contents

- [Features](#features)
- [Architecture](#architecture)
- [Local setup](#local-setup)
- [Environment variables](#environment-variables)
- [Security and data-minimisation decisions](#security-and-data-minimisation-decisions)
- [Testing](#testing)
- [What I would change for production](#what-i-would-change-for-production)

## Features

**Public page** (`/`): tagline, a read-only list of available tools (name and category only, no owner details), and a "Sign in to lend or borrow" button wired to Clerk.

**Signed-in dashboard** (`/app`)
- **Browse:** all tools with availability (Available / On loan), filterable by category, with a "Request to borrow" form per tool.
- **My listings:** list a tool (name, category, condition, short description), edit or delete your own.
- **My requests:** your borrow requests and their status; cancel a pending one.
- **Incoming requests:** approve or decline requests on your tools; mark a loan returned.
- **Automation activity** on each loan, e.g. "Reminder sent 2 days ago" or "Notification failed".

**Roles**
| | user | admin |
|---|---|---|
| Create, edit, delete own listings | ✅ | ✅ |
| Act on requests involving own tools or own borrowing | ✅ | ✅ |
| Remove any listing | | ✅ |
| View all loans | | ✅ |
| Mark a lender as Trusted Lender | | ✅ |
| See failed automations | | ✅ |

## Architecture

```
 Browser (Next.js + Clerk)
   │  Clerk session → JWT
   ▼
 Convex ── queries / mutations ── every function checks identity + role
   │                                  (convex/lib/auth.ts)
   │ mutation changes a loan
   │   → records an automationEvent (idempotency key: loanId:event)
   │   → schedules notifications.deliver
   ▼
 notifications.deliver (action) ──HMAC-signed POST──▶ n8n "Request notification"
   retries 5× with exponential backoff                 verify signature → dedupe → notify
   then marks the event "failed"

 n8n "Daily overdue reminders" (08:00 UTC)
   ──HMAC-signed GET──▶ Convex  /n8n/overdue-loans
   send reminder per loan
   ──HMAC-signed POST─▶ Convex  /n8n/reminder-status   (idempotent write-back)

 n8n "Error handler": runs when either workflow fails after its retries
```

### Code map

| Path | What it does |
|---|---|
| `convex/schema.ts` | `users`, `tools`, `loans`, `automationEvents`, with indexes |
| `convex/lib/auth.ts` | `getViewer` / `requireViewer` / `requireAdmin`: identity comes only from the Clerk JWT |
| `convex/tools.ts` | Public and signed-in listing queries; create, update, remove with ownership checks |
| `convex/loans.ts` | Request, approve/decline, cancel, mark returned; overlap and date validation |
| `convex/notifications.ts` | Queues and delivers signed webhook events to n8n, with retries |
| `convex/http.ts`, `convex/automation.ts` | Signed HTTP endpoints for n8n: overdue loans and reminder write-back |
| `convex/lib/signing.ts` | HMAC-SHA256 signing and verification, timestamp freshness window, constant-time compare |
| `convex/seed.ts` | Demo data for local testing (internal only) |
| `src/proxy.ts` | Clerk middleware (`proxy` is the Next.js 16 name for middleware); protects `/app` |
| `src/app/page.tsx` | Public page |
| `src/app/app/page.tsx`, `src/components/*` | Dashboard |
| `n8n/workflows/*.json` | Exported n8n workflows (no secrets inside) |
| `scripts/` | A fake n8n receiver and an end-to-end endpoint test |

### Data model

- **users:** Clerk `tokenIdentifier`, name, email, `role` (`user` or `admin`), `trustedLender`.
- **tools:** owner, name, category, condition, description.
- **loans:** tool, borrower, lender, `startDate` and `endDate` (inclusive ISO dates), status `requested → approved | declined | cancelled`, then `approved → returned`.
- **automationEvents:** one row per logical automation event, keyed by `eventKey`: status (`pending`, `sent`, `failed`), attempt count, last error.

A tool is **on loan** when an approved, unreturned loan has started. A loan is **overdue** when it is approved, its end date has passed, and it has not been returned.

## Local setup

**Prerequisites:** Node 20+, Docker (for n8n), a free [Clerk](https://clerk.com) account. Convex runs locally without an account.

### 1. App and Convex

```bash
npm install
npx convex dev          # first run creates a local deployment and writes .env.local
```

Leave `npx convex dev` running. In a second terminal:

### 2. Clerk

1. Create a Clerk application, then activate the **Convex integration** in the Clerk dashboard.
2. Copy the publishable and secret keys into `.env.local` (see `.env.local.example`).
3. Point Convex at your Clerk instance:

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://<your-instance>.clerk.accounts.dev
```

### 3. Shared secret and n8n

```bash
cp .env.example .env
# Fill N8N_SHARED_SECRET and N8N_ENCRYPTION_KEY with fresh values from:
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

npx convex env set N8N_SHARED_SECRET <same value as in .env>
npx convex env set N8N_REQUEST_WEBHOOK_URL http://127.0.0.1:5678/webhook/lendloop-request

docker compose up -d
docker compose exec n8n n8n import:workflow --separate --input=/workflows
```

Open n8n at http://localhost:5678, create the owner account, then **activate** "LendLoop – Request notification" and "LendLoop – Daily overdue reminders". Both already point at "LendLoop – Error handler" as their error workflow.

### 4. Run

```bash
npm run dev             # http://localhost:3000
```

Sign in, list a tool, and request it from a second account. The n8n execution log shows the notification.

**Make yourself admin.** Admin can't be granted from the browser on purpose:

```bash
npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'
```

**Demo data:** `npm run seed` adds three users, three tools, one overdue loan and one pending request.

## Environment variables

| Variable | Where | Purpose |
|---|---|---|
| `NEXT_PUBLIC_CONVEX_URL`, `NEXT_PUBLIC_CONVEX_SITE_URL`, `CONVEX_DEPLOYMENT` | `.env.local` | Written by `npx convex dev` |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | `.env.local` | Clerk keys |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex env | Issuer Convex trusts for Clerk JWTs (declared in `convex/convex.config.ts`, so a deploy fails if it is missing) |
| `N8N_SHARED_SECRET` | Convex env **and** `.env` | HMAC key shared by Convex and n8n (at least 32 characters) |
| `N8N_REQUEST_WEBHOOK_URL` | Convex env | n8n webhook for request notifications |
| `N8N_ENCRYPTION_KEY` | `.env` | Encrypts credentials stored inside n8n |
| `CONVEX_SITE_URL` | `.env` | Convex HTTP actions URL as seen from the n8n container |

Inside n8n the secret is exposed as `LENDLOOP_N8N_SECRET` and the Convex URL as `LENDLOOP_CONVEX_SITE_URL` (see `docker-compose.yml`). The workflow JSON only references them as `$env.…`.

## Security and data-minimisation decisions

### Access control is enforced in Convex, not the UI
- Every query and mutation resolves the caller from the verified Clerk JWT (`ctx.auth`). No function accepts a user ID from the client.
- Ownership is checked on every write: only the owner can edit a listing; only the lender can approve, decline or mark returned; only the borrower can cancel. Admin is checked server-side for removing others' listings, viewing all loans, Trusted Lender and failed automations.
- "Not found" and "not yours" return the same error, so IDs can't be probed.
- Admin can only be granted through an **internal** function (`users:setRole`), callable from the Convex CLI or dashboard but not from the browser. Everyone signs up as `user`.
- Hiding the Admin tab in the UI is a convenience only; the functions behind it reject non-admins.
- `/app` is also protected by Clerk middleware, as defence in depth.

### Integration secured in both directions
- **Convex → n8n:** each webhook is signed with HMAC-SHA256 over `timestamp.body` (`x-lendloop-signature`, `x-lendloop-timestamp`). n8n verifies it with a constant-time compare and answers 401 on mismatch.
- **n8n → Convex:** the overdue-loans GET and the reminder write-back are signed the same way and verified in Convex HTTP actions.
- **Replay protection:** a timestamp older than 5 minutes is rejected, and the timestamp is part of the signed message.
- **Secrets** live in Convex environment variables and n8n's environment, never in code or in the exported workflow JSON.

### Idempotency
- **Notifications:** each loan transition creates one `automationEvent` keyed `loanId:event`, so a transition can never notify twice. Convex sends the key as `idempotency-key`, and n8n also remembers recent keys, so a retried delivery is acknowledged without a second message.
- **Reminders:** the write-back is keyed on `(loanId, reminderDate)`. A retried or re-run workflow updates the same record. A late "failed" report can't downgrade a "sent" one. Loans already reminded today are left out of the overdue list, so re-running the workflow sends no duplicate reminders.

### Failures are visible
- Convex retries webhook delivery 5 times with exponential backoff (30 s to 4 min), then marks the event `failed` and logs it. Failed events appear in the Admin tab, and on the loan itself ("Notification failed").
- n8n HTTP nodes retry 3 times. If a workflow still fails, the **Error handler** workflow runs and logs a structured alert (swap in Slack or email for production). A reminder that fails to send is written back as `failed` rather than skipped.

### Data minimisation
- The **public page** returns tool name and category only: no IDs, owners, descriptions or conditions.
- **Other users** see each other's first name only. Email addresses are never sent to the browser, except to admins in the Admin tab.
- **Webhook payloads** carry only what the message needs: event, tool name, dates, and the recipient's first name and email. No user IDs and no other party's contact details.
- **The overdue endpoint** returns loan ID, borrower first name and email, tool name, due date and days overdue. Nothing else.

### Input validation
- Lengths are capped (name, description), dates are validated as real ISO dates, start dates can't be in the past, loans are capped at 30 days, approved loans can't overlap, and you can't borrow your own tool or file a duplicate pending request.
- The HTTP endpoints cap body size and validate the payload shape before touching the database.

## Testing

With `npx convex dev` running and demo data seeded (`npm run seed`):

```bash
# Endpoint checks: rejects unsigned, wrong-signature, stale and tampered requests;
# checks minimal fields; checks idempotent write-backs.
N8N_SHARED_SECRET=<secret> CONVEX_SITE_URL=http://127.0.0.1:3211 npm run test:endpoints

# Stand-in for the n8n webhook if you want to see signed notifications without n8n:
N8N_SHARED_SECRET=<secret> npm run fake-n8n
npx convex env set N8N_REQUEST_WEBHOOK_URL http://127.0.0.1:5679/webhook/lendloop-request
```

Also: `npm run typecheck`, `npm run lint`, `npm run build`.

## What I would change for production

- **Real delivery:** replace the mock notify and reminder nodes with email (Resend or SES) or Slack, with bounce and unsubscribe handling. Route Error handler alerts to an on-call channel.
- **Durable dedupe in n8n:** n8n's workflow static data is fine for a demo. In production I'd rely on the Convex event key and, if n8n is scaled out, keep seen keys in Redis or Postgres.
- **Raw-body signing:** the notification workflow re-serialises the parsed JSON to check the signature. That works because Convex sends compact JSON, but I'd switch the webhook to raw-body mode and verify the exact bytes.
- **Secret rotation:** accept two secrets during a rotation window, and move secrets to a secret manager.
- **n8n hosting:** run n8n behind HTTPS with Postgres as its database, queue mode for scale, and basic auth or SSO on the editor. Restrict the webhook path at the edge (rate limiting, IP allow-list).
- **Scale:** paginate listings and loans instead of bounded `take()` reads; maintain availability as a field updated by triggers instead of computing it per read; add a cron in Convex as a backstop for stuck `pending` events.
- **Observability:** structured logs shipped to Datadog or Sentry, and alerts on the failed-automations count.
- **Tests:** Convex function tests with `convex-test` for every permission rule, plus Playwright end-to-end tests for the main flows.
- **Privacy:** retention limits on loans and automation logs, and a "delete my account" flow that removes or anonymises a user's data.
