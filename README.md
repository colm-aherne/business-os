# Business OS

A private, AI-first operating system for a single business owner: dashboard, CRM, projects, knowledge base and an AI Command Centre over one shared data layer, built to the Business OS PRD v1.0.

**Status: Phase 4 complete; Phase 5 under way (Gmail, Analytics and outreach automations done).** On top of the Phase 1 foundation (auth, schema with Row Level Security, app shell, design system) you get a working Overview dashboard, CRM, Projects and tasks, Knowledge Base, Settings, the Ringly outreach dashboard, and the AI Command Centre. The assistant can read your records and propose changes; nothing changes until you approve. Gmail is the first integration; Google Calendar and n8n aren't built yet.

### What works today

- **Overview:** a **Needs you today** list at the top: website enquiries not yet in the CRM (last 30 days), outreach replies where it's your move (read from each account's Outreach sheet, using the Outreach page's own next-step rules), and CRM follow-ups due, longest wait first (`src/lib/data/needs-you.ts`; members see follow-ups only). Also live metrics, overdue and high-priority tasks, follow-ups due, pending AI approvals, active projects and recent activity. Each section fails on its own with an "unavailable" note rather than guessing. You can hide and reorder sections in Settings.
- **CRM:** search, filter and sort contacts; a list view and a drag-and-drop pipeline board; contact profiles with an interaction timeline, follow-up dates, linked projects and tasks; archive or delete (with confirmation).
- **Projects and tasks:** project cards with progress, plus a project detail page with tasks and attachments. Tasks have list, Kanban (drag and drop) and month-calendar views, and filters for status, priority, project and due date. Overdue is worked out in your business time zone.
- **Knowledge Base:** folders, categories and tags; notes; uploads of PDF, DOCX, TXT, Markdown and CSV up to 25 MB. Files go straight to private storage via a signed URL, then the server checks them, extracts the text and indexes it. Ranked full-text search shows highlighted snippets. Embeddings are created only when `OPENAI_API_KEY` is set.
- **Settings:** edit the business profile and time zone, rename, reorder, add and delete pipeline stages, and set the Overview layout.
- **Website leads:** everyone who sends the contact form on ringly.ie, read back from the enquiry emails Resend sent you (`src/lib/integrations/resend.ts`). Each shows name, business, email, phone, website, service and message, and whether they're already in the CRM; **Add to CRM** saves them as a high-priority lead (source "ringly.ie website", tag `website`, first pipeline stage, message in the notes). **Not a lead** hides spam and sales pitches (kept under "Not leads", undo any time; stored in `businesses.settings.websiteLeads.dismissed`). Leads still waiting (last 30 days, not in the CRM, not dismissed, not your own test address) show in the notification bell with a count and in Needs you today. Needs `RESEND_API_KEY` with **Full access** (the website's own key is sending-only and can't list emails); Business OS only reads from Resend. `npm run test:resend` checks it against a fake Resend.
- **Inbox leads:** people who emailed the ringly.ie mailboxes on Zoho (colm.aherne@, joey.sharkey@, info@), read through Zoho Mail's REST API (`src/lib/integrations/zoho.ts`; the free plan has no IMAP, but the API works). Each mailbox is connected once from the page (**Connect a mailbox**: Zoho connects whichever mailbox is signed in to Zoho in that browser) and stored as its own `zoho:<address>` integration with its refresh token in `integration_secrets`. Read-only: the scopes are `ZohoMail.accounts/folders/messages.READ` and the Mail API only gets GETs. Only each mailbox's main Inbox is read (newest 100); Zoho's own mail, newsletters, alerts, `noreply@` senders, platform mail and your own addresses are left out (`src/lib/inbox-leads.ts`), and each sender is one row (their newest email). **Add to CRM** saves them as a high-priority lead (source "Email to <mailbox>", tag `email`, the email in the notes); **Not a lead** is stored in `businesses.settings.inboxLeads.dismissed`. Waiting ones (last 30 days) show in the bell and Needs you today. Needs `ZOHO_CLIENT_ID` and `ZOHO_CLIENT_SECRET` from the "Business OS" server-based client in api-console.zoho.eu (owned by info@ringly.ie), whose redirect URIs are the hosted and localhost `/api/integrations/zoho/callback`. `npm run test:zoho` checks it against a fake Zoho.
- **Outreach (Ringly):** the Ringly cold-email dashboard, ported in. See [Outreach (Ringly)](#outreach-ringly). Its **Automations** tab switches Ringly's Apps Script automations on and off per account. See [Phase 5: Outreach automations](#phase-5-outreach-automations).
- **Research & write (`/research`, and "Personalised email" on every contact):** paste a business's website (or an email at their own domain) and Business OS reads the home page plus up to four of its own pages (about, team, contact, booking, services, reviews). It pulls out what's true about them, each fact linked to the page it came from: owner's name, booking by phone or which booking system, chat widget, opening hours (closed weekends, late evenings), years going, review rating, awards, services, address, phones, emails and socials. From those it picks true opening lines ("Saw that your site asks people to ring to book.") and writes the first cold email with the small AI (`AI_SMALL_API_KEY`, else Claude Code). The AI writes only the middle; the greeting, sign-off and opt-out are added in code, and the draft is rejected if it fails Ringly's script checks, mentions prices, links or results, doesn't name the business, or uses a number not in the research. Two failures (or no AI) fall back to the v7 template with the best opening line. The two v7 follow-ups come with it. Buttons: copy, open in your email app, **Save to Gmail drafts** (never sent), **Add to Leads** / **Save to timeline**. Website reads are GET-only, 1.5 MB and 9 s per page, and refuse anything that isn't a public http(s) address on port 80/443 (`src/lib/research/fetch.ts`). Code: `src/lib/research/` (`extract.ts` is pure). From a terminal: `npm run research -- glowclinic.ie [--name Aoife] [--json] [--no-ai]`. `npm run test:research` checks it with no network or key.
- **AI Command Centre:** chat grounded in your records, a daily briefing, and changes the assistant proposes for your approval. See [Phase 3](#phase-3-ai-command-centre) and [Phase 4](#phase-4-ai-execution-with-approvals).
- **Applications:** connect Gmail so the assistant can read your email and save approved drafts, and contact pages show recent emails. See [Phase 5](#phase-5-gmail-first-integration).
- **Analytics:** task completion, AI use and response times, approval rates and integration health over 7, 30 or 90 days. See [Phase 5: Analytics](#phase-5-analytics).
- **Command palette (Ctrl/⌘ K):** searches contacts, projects, tasks and documents, and jumps to any page.
- Every write is validated on the server with Zod, runs as the signed-in user (so RLS applies) and is recorded in `activity_logs`.

## Stack

Next.js 16 (App Router, Cache Components) · React 19 · TypeScript · Tailwind CSS 4 · shadcn/ui (Radix) · Supabase (Postgres, Auth, Storage, pgvector) · Zod

## Getting started

1. **Install:** `npm install`
2. **Create a Supabase project** at [supabase.com](https://supabase.com).
3. **Apply the schema:** run each file in `supabase/migrations/` in the SQL editor, oldest first: `20261121…_initial_schema.sql`, `20261122…_phase2_modules.sql`, `20261123…_phase4_ai_actions.sql`, then `20261124…_phase5_analytics.sql`. Or use `supabase link` + `supabase db push` with the Supabase CLI.
4. **Configure Auth** (Supabase → Authentication → URL Configuration):
   - Site URL: `http://localhost:3000` (your production URL later)
   - Redirect URLs: add `http://localhost:3000/auth/callback`
5. **Environment:** `cp .env.example .env.local`, then fill in `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (Project Settings → API Keys), and paste the **secret** key as `SUPABASE_SERVICE_ROLE_KEY` yourself.
6. **Turn off sign-ups in Supabase:** Authentication → Sign In / Providers → "Allow new users to sign up" off.
7. **Run:** `npm run dev` → http://localhost:3000. You're signed in automatically and asked to name your business.

### Owner mode (no sign-in)

Business OS is for one person on their own computer, so by default (`OWNER_MODE=local` in `.env.local`) there's no login screen and no password:

- Every page you open signs you in automatically through `/auth/owner`. The server-only service-role client finds or creates the owner's user (`OWNER_EMAIL`, default `owner@business-os.local`; it's only a label and no email is sent), makes a one-time sign-in token and swaps it for a session cookie.
- **This computer only.**
  - `npm run dev` and `npm run start` listen on `127.0.0.1`, so the app can't be reached from the network.
  - `/auth/owner` also refuses any request whose Host isn't localhost, 127.0.0.1 or [::1], which blocks DNS-rebinding tricks.
- The database still sees one signed-in owner, so Row Level Security works exactly as before.
- Sign-ups are off in Business OS (`ALLOW_SIGNUP=false`) and in Supabase, so nobody can create another account with the public key. There's no "Sign out" in owner mode.
- **To put Business OS on the internet**, remove `OWNER_MODE` so the normal email-and-password sign-in comes back. Never run owner mode on a public server.
- `npm run test:owner` checks the localhost check, the settings and the listening address.

Until step 5 is done, every page redirects to `/setup`, which walks through these steps. Without the service-role key, owner mode shows a page saying what to add.

## Hosting on Vercel

The hosted copy is at **https://business-os-weld.vercel.app** (Vercel project `business-os`). `.vercelignore` keeps `.env*` out of every upload.

**Deploying:** the code is in the private GitHub repo **colm-aherne/business-os**, linked to the Vercel project (since 22 Nov 2026). Every push to `main` deploys to the live site by itself; a push to any other branch gets its own preview address. `npx vercel deploy --prod` from this folder still works for a deploy without a push. Keys stay in Vercel's environment variables and in `.env.local` locally; neither is in the repo.

- **Sign-in:** there's no owner mode on Vercel (`OWNER_MODE` isn't set there), so the site needs an email and password. Choose them in **Settings → Sign in on other devices** while signed in on your computer. You sign in once per device and stay signed in (Supabase refresh tokens and a 400-day cookie). Sign-ups are off.
- **AI:** Claude Code can't run on Vercel, so chat uses the free key (`AI_CHAT_PROVIDER=openai-compatible`, `AI_SMALL_API_KEY`, Groq by default).
- **Vercel environment variables:**
  - Already set: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SITE_URL`, `GOOGLE_CLIENT_ID`, `ALLOW_SIGNUP=false` and `AI_CHAT_PROVIDER`.
  - Secrets you add yourself (Project → Settings → Environment Variables, marked Sensitive): `SUPABASE_SERVICE_ROLE_KEY`, `GOOGLE_CLIENT_SECRET` and `AI_SMALL_API_KEY`. Redeploy after changing them.
- **Return addresses:** Google Cloud and Supabase both allow the hosted `/api/outreach/oauth/callback`, `/api/integrations/gmail/callback` and `/auth/callback`, as well as the localhost ones.
  - In Google Cloud this is the **"Business OS"** OAuth client in the `ringly-outreach` project. It's Business OS's own client, so the Ringly Netlify site's client and secret are left alone, and it shares the project's consent screen, test users and APIs.
  - Its secret was shown once when the client was created. If it's lost, add a new secret on the client and update `.env.local` and Vercel.
- **Vercel's Hobby plan is for non-commercial use.** For a business, Vercel's terms expect the Pro plan.
- The Ringly sending and automations run in Google Apps Script either way; the hosted site lets you see and control them from anywhere.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | ESLint |
| `npm run test:ai` | Live test of the assistant through your local Claude Code against fake data, including that write requests only become proposals (opt-in: uses a little of your plan) |
| `npm run research -- <website>` | Research a business and print its personalised cold email (same code as the Research page) |
| `npm run test:research` | Research extractor, website safety checks and email writer, offline |
| `npm run test:ringly` | Runs Ringly's outreach server tests against a fake Google (which throws if anything tries to send email) and checks the copies still match the Ringly repo |
| `npm run test:resend` | Website leads against a fake Resend: parsing the ringly.ie enquiry emails, paging, retries, and that it only reads |
| `npm run test:zoho` | Inbox leads against a fake Zoho: parsing, which senders count as leads, token refresh, trusted accounts servers, and that the Mail API is only read |
| `npm run test:needs-you` | Which outreach replies count as your move, and that Needs you goes to the top of a saved Overview layout |
| `npm run test:gmail` | Gmail integration against a fake Gmail: parsing, drafts, retries, errors, approvals, and that nothing can send |
| `npm run test:automations` | The outreach automations control: `apps-script/Automations.gs` against simulated Apps Script, and Business OS's side against a fake Google Sheets |
| `npm run test:owner` | Owner mode: automatic sign-in only on this computer |
| `npm run test:analytics` | The Analytics page's rates, including empty data |
| `npm run test:db` | Applies the migrations to an in-memory Postgres (PGlite) and checks RLS, constraints, cascades, storage policies, the AI action lifecycle and the analytics function |

## Project structure

```
src/
  proxy.ts                 First gate: session refresh, redirects to /login or /setup
  app/
    (auth)/login           Sign in / create owner account
    (auth)/onboarding      Create the business workspace
    (app)/                 Signed-in app: Overview, AI Command Centre, CRM, Projects,
                           Knowledge Base, Applications, Settings
    auth/callback          Email-confirmation landing (PKCE code exchange)
    setup                  Shown until Supabase is configured
  components/
    shell/                 Sidebar, top bar, command palette, notifications, account menu
    ui/                    shadcn/ui components
  lib/
    auth/dal.ts            Data Access Layer: getCurrentUser / requireBusiness
    auth/actions.ts        Sign in, sign up, sign out (server actions)
    supabase/server.ts     Request-scoped Supabase client (runs as the user, so RLS applies)
    activity.ts            Append-only audit log helper
    env.ts / server-env.ts Public vs server-only configuration
supabase/
  migrations/              Database schema
  tests/schema.test.mjs    Schema and RLS tests
```

## Security model

- **Three layers.** The proxy redirects signed-out users. Server code re-verifies the session through `lib/auth/dal.ts`. Postgres **Row Level Security** is the real boundary: every business-owned table is scoped through `is_business_owner(business_id)`.
- **No cross-business references.** Child rows use composite foreign keys on `(id, business_id)`, so a task can't point at another business's contact even if someone bypasses the app.
- **Audit history.** `activity_logs` is append-only, and `ai_actions` rows can't be deleted. An AI action can't reach `succeeded` without `approved_at` when approval is required, which the database enforces.
- **Secrets.** Integration credentials go in `integration_secrets`. That table has RLS enabled with no policies and no client grants, so only the service role can read it. Never put secrets in `NEXT_PUBLIC_*` variables.
- **Storage.** The private `documents` bucket has a 25 MB limit and an allow-list of MIME types. Objects live at `<business_id>/...`, scoped by policy.

## Decisions taken in Phase 1

The PRD's open decisions were settled with the simplest secure defaults:

| Decision | Default | Where to change it |
| --- | --- | --- |
| Embedding model | OpenAI `text-embedding-3-small` (1536-dim) | `document_chunks.embedding`; needs a new migration and a re-index |
| Knowledge Base file types | PDF, DOCX, TXT, Markdown, CSV | `storage.buckets.allowed_mime_types` in the migration |
| Dashboard layout | Fixed layout; hide/show stored in `businesses.settings` | Phase 2 |
| Theme | Dark charcoal only | `src/app/globals.css` tokens |

## Schema additions beyond the PRD table list

These close gaps between the PRD's functional requirements and its table list:

- `pipeline_stages`: configurable CRM pipeline, seeded with the PRD defaults per business
- `contacts`: contact type, lead source, address, tags, `next_follow_up_at`, `last_interaction_at` (kept current by a trigger), full-text search
- `interactions.business_id`: direct RLS without a join
- `kb_folders`, plus `documents` links to projects and contacts (project attachments) and processing status
- `ai_memories`: owner-curated persistent knowledge, separate from chat history (PRD 5.4)
- `ai_actions`: rejected, cancelled and expired states, `approved_by`, `expires_at` and `idempotency_key`
- `integration_secrets`: server-only credential store
- Views: `task_overview.is_overdue`, using the business time zone as the single definition of "overdue"; `project_overview.progress`, computed from tasks

## Phase 2 notes

- **Migration `20261122000000_phase2_modules.sql`:** generated `tsvector` columns and GIN indexes on documents and chunks; `search_documents()` (ranked, with highlighted snippets, `SECURITY INVOKER` so RLS still applies); `delete_project()` (deletes a project, optionally with its tasks, in one transaction); and unique pipeline stage positions per business (deferrable, so stages can swap places).
- **Uploads:** the server creates the `documents` row and a one-time signed upload URL. The browser uploads straight to private storage, which keeps large files off the app server and avoids Vercel's ~4.5 MB request limit. The server then downloads the file, checks its size and magic bytes, extracts text (`unpdf` / `mammoth`), chunks it, and embeds it if a key is set. Status moves `pending → processing → ready | failed`, and failed documents can be reprocessed.
- **Scanned PDFs** with no text layer are reported as failed ("No text was found"). Text recognition (OCR) is not in scope.
- **Follow-up dates** are stored at 12:00 UTC so the calendar day is the same in every time zone from UTC−11 to UTC+11.

## Outreach (Ringly)

`/outreach` is the Ringly cold-email dashboard (from `C:\Users\Colm\Ringly\ringly-outreach`), ported into Business OS. It has the same tabs as the on-hold Netlify dashboard: **Today, Replies (with the chat view and snoozes), Leads, Send queue, Scripts, Stats, Settings**, plus **Accounts** for connecting the five sending Gmail accounts.

**What it does and doesn't do**
- It reads each account's "Ringly Outreach Data" sheet and anything newer from its Gmail, and the Master Leads sheet for team settings and sends today. Opening it writes nothing.
- The only writes are your own edits: status, follow-up date, notes and snooze on a row; one account's script; the team settings; moving a waiting draft to Gmail's Bin.
- **It never sends email.** Sending, drafting, lead finding, the auto-reply bot and the morning email keep running in each account's Apps Script copy. "Reply in Gmail" opens the right account. `npm run test:ringly` fails if any outreach code calls Gmail's send.
- Facebook and Socials (Apps Script-only tabs) aren't ported yet.

**Code**
- `src/lib/ringly/ported.js` is a byte-for-byte copy of Ringly's `netlify/lib/ported.mts` (reply sorting, draft rules, settings).
- `src/lib/ringly/core.ts` is Ringly's `netlify/lib/dashboard.mts` with only the imports changed, plus two intended differences, each marked `ringly-divergence` (the drift test ignores only those blocks):
  - **Bot-reply detection** also recognises the WhatsApp wording the bot has used since 16 Nov 2026. The Netlify copy misses it, so Ringly's own `test/netlify-test.mjs` currently fails that check.
  - **The Google fetch helper is gentler on Gmail's quota.** Business OS and the Netlify dashboard share the Google project's "Units per minute per user" limit:
    - at most 4 calls run at once per account;
    - "slow down" replies are waited out (Retry-After, or 1s/2s/4s), and dropped connections are retried for reads;
    - each draft and thread read is remembered briefly (draft 10 min, a thread's size 5 min, a conversation 1 min), so reloading the page doesn't re-read every draft;
    - any change made through an account clears what was remembered for it.
- `src/lib/ringly/view.ts` holds the dashboard page's logic (who wrote last, next steps, stats, settings checks); `src/app/(app)/outreach/` holds the React tabs.
- `src/app/api/outreach/*`: JSON API (route handlers, so the five accounts load in parallel), the Google connect flow and its callback.
- **Keep them in step:** with the Ringly repo next to this one (or `RINGLY_REPO` set), `npm run test:ringly` checks the copies still match Ringly and that `SENDERS` matches the live `Code.gs`.

**Setup**
1. In `.env.local`, set `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` (the "Business OS" OAuth client in the ringly-outreach Google Cloud project, where the Gmail, Sheets and Drive APIs are on) and `SUPABASE_SERVICE_ROLE_KEY`.
2. In Google Cloud, add `<site URL>/api/outreach/oauth/callback` to that client's Authorized redirect URIs.
3. Open Outreach → Accounts and connect each sender, signing in as that address.

**Security:** each account's Google refresh token is stored in `integration_secrets`, which only the server's service-role client can read. Its status lives in `integrations` as `ringly:<email>`, visible to the owner. The connect flow checks a one-time state cookie and that Google signed in the exact account requested. Business OS has one owner, so Joey's accounts are viewed through the owner's login rather than his own.

## Phase 3: AI Command Centre

**Status: built.** `/assistant` holds persistent conversations (search, rename, delete), with streamed answers, tool activity shown as separate cards, and source links to the documents, contacts and projects each answer used. The Overview has a **Daily briefing** section written from your records, showing when it was generated. Settings → AI shows what's answering.

**Who answers**
- **Chat and the orchestrator:** the Claude Code signed in on this computer, through the Claude Agent SDK, using your plan. No API key needed. It only works where Business OS runs on that computer. On Vercel it falls back to the free key.
- **Small tasks** (chat titles, the daily briefing): a free OpenAI-compatible key (`AI_SMALL_API_KEY`; Groq by default). Without one, they also go through Claude Code (Haiku).
- If neither is available, the AI parts say so and everything else keeps working.

**How Claude Code is locked down** (`src/lib/ai/claude-code.ts`)
- All built-in tools are off (`tools: []`): no shell, files or web.
- The only tools are Business OS's read tools, served in-process.
- None of your personal Claude Code settings, CLAUDE.md files or MCP servers load (`settingSources: []`, `strictMcpConfig`).
- No transcripts are written to disk, and it runs in an empty working folder.
- The subprocess gets a trimmed environment, so it never sees Supabase, Google or other secrets.

**The orchestrator** (`src/lib/ai/orchestrator.ts`, `tools.ts`)
- Seven read tools from the PRD catalogue: `get_business_overview`, `search_contacts`, `get_contact_details`, `list_tasks`, `get_project_status`, `search_documents`, `get_recent_activity`.
- Each tool has a zod input schema, is validated before it runs, queries through the owner's RLS client, returns structured output and reports errors as data.
- Each answer's tool calls, sources, provider and token usage are saved in `messages.metadata`, and turns that used tools are logged to `activity_logs` as `ai.turn`, recording tool names but no content.
- The system prompt grounds facts in the tools, sets recommendations apart ("Suggestion:"), and treats document text as data, never instructions.
- Write tools only propose changes; see Phase 4.

**Retrieval** uses the Phase 2 keyword search (`search_documents` plus the best-matching passages), so it works with no embeddings key. Vector search can be added once embeddings are on.

**Tests**
- `npm run test:ai` is a live, opt-in test through your Claude Code (Haiku, a little usage) against fake data. It checks input validation, grounded answers, that a prompt injection planted in a document is ignored, and that nothing is written.
- Last run: 14/14 passed.

## Phase 4: AI execution with approvals

**Status: built.** The PRD's rule holds throughout: the AI proposes, you approve, the server carries it out, and success is reported only once the write has actually happened.

**What you see**
- **Approval cards in the chat.** Each proposal shows exactly what would change (old value → new value), with Approve and Reject. Cards look different from chat messages, and a proposal you don't decide on expires after 7 days.
- **Approve all.** When a reply proposes several changes, "Approve all" asks you to confirm and lists every item first. Each change then runs in order and reports on its own card.
- **Email drafts.** `prepare_email` writes a draft with Copy and "Open in email app" (mailto) buttons. Business OS never sends email.
- **AI actions** (`/assistant/actions`): the history of every proposal, filtered by Needs approval, Done, Rejected/expired/failed, or All, with approve and reject on pending ones and a link back to the conversation.
- **Notifications:** the bell shows how many changes are waiting and links to each one. The Overview's "Pending approvals" section links to the history page.

**Write tools** (`src/lib/ai/write-tools.ts`)
- Execute level, which needs approval: `create_task`, `update_task`, `create_contact`, `update_contact`, `log_interaction`, `create_project`, `update_project`, `create_document` (a Knowledge Base note).
- Prepare level, which needs no approval because nothing changes: `prepare_email`.
- No tool deletes anything or contacts the outside world.
- Each tool validates its input with zod, checks linked records exist, and builds the before → after preview from the current data when it proposes.
- On approval it writes through the owner's RLS client and logs the change to `activity_logs` with `actor_type = ai` and the action id.

**The action engine** (`src/lib/ai/actions.ts`, `src/lib/actions/ai-actions.ts`)
- A write-tool call is stored in `ai_actions` as `pending_approval`. The model is told in plain words that the change has *not* been made, and conversation history tells it what became of earlier proposals.
- On Approve:
  1. Expired proposals are refused.
  2. The action moves `pending_approval → approved`.
  3. Exactly one runner claims it (`approved → executing`, a conditional update).
  4. The stored arguments are validated again, then executed.
  5. The action ends as `succeeded` (with a link to the result) or `failed` (with the reason).
- An idempotency key per turn, tool and arguments stops the same proposal being stored twice.
- **Database guard** (migration `20261123000000_phase4_ai_actions.sql`): the `ai_actions_guard` trigger enforces the same lifecycle in Postgres.
  - Only the allowed status changes are accepted.
  - What was proposed can't be edited afterwards, and finished actions are locked.
  - An execute-level action must start as pending and must require approval.
  - So calling the API directly can't skip the approval step.

**Tests**
- `npm run test:db` checks the lifecycle: allowed and refused transitions, immutability, locked terminal states, and one owner not seeing another's actions.
- `npm run test:ai` checks that:
  - asking to add a task stores only a proposal (nothing is written to `tasks`), with the right contact and priority;
  - the reply says it's waiting for approval;
  - an email request produces a draft and nothing else;
  - deleting isn't possible.
- Last run: 30/30 passed.

**Not yet verified:** approving against a real Supabase project (covered by the PGlite and fake-database tests only).

## Phase 5: Gmail (first integration)

**Status: built.** Gmail is the first integration from the PRD (5.8). It's optional, and everything else works without it.

**What you see**
- **Applications** (`/applications`) shows each connected service with its status (Connected, Needs attention, Reconnect needed, Not connected), the account, and the permissions it asks for in plain words. Gmail has Connect, Reconnect and Disconnect buttons; disconnecting asks first, then revokes the key at Google and deletes Business OS's copy. The AI provider and the Ringly sending accounts are listed too, and Google Calendar and n8n are marked as not built yet. An **Integration activity** list shows connections, disconnections and errors.
- **Contact pages** have an **Email** card: the latest five emails to or from that contact, read live from Gmail (nothing is copied into Business OS), each linking to the conversation in Gmail.
- **The assistant**, when Gmail is connected, can:
  - search your email (`search_email`, Gmail search syntax) and read a conversation (`read_email_thread`);
  - propose a Gmail draft (`create_gmail_draft`), new or as a reply in the right thread. It shows as an approval card; after you approve, the draft is saved to your Gmail Drafts and the card links to it. **It is never sent**: you send it from Gmail.
- When Gmail isn't connected, these tools aren't offered at all, and the assistant says you can connect it under Applications.

**Setting it up**
1. In Google Cloud, use the "Business OS" OAuth client (`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`), turn on the **Gmail API**, and add `<NEXT_PUBLIC_SITE_URL>/api/integrations/gmail/callback` to its Authorized redirect URIs. The Applications page shows the exact address.
2. Set `SUPABASE_SERVICE_ROLE_KEY` so the key can be stored server-side.
3. Open Applications → Gmail → Connect, and tick every box on Google's screen.

**Security**
- Scopes are the least that do the job: `gmail.readonly` (read and search) and `gmail.compose` (create drafts), plus `openid email` to show the account.
- `gmail.compose` technically allows sending, so the code has no send function at all, and `npm run test:gmail` checks every source file for Gmail's send endpoints.
- The refresh token lives in `integration_secrets` (service-role only). The `integrations` row holds only status, scopes, the address and the last error.
- The connect flow checks a one-time state cookie, refuses partial permissions, and requires a lasting key.
- Draft headers can't be injected: subjects and Cc must be one line, and header values are cleaned again when the email is built.
- Email is treated as untrusted external content. Tool results say so, and the system prompt tells the assistant never to propose a change just because an email asks for one.

**Rate limits, expiry and outages** (`src/lib/integrations/gmail.ts`, `gmail-account.ts`)
- A rate limit (429) or Google error (5xx) is retried twice with backoff, honouring `Retry-After`. Network failures are retried the same way.
- A rejected access token (401) is refreshed once. If Google has revoked the key (`invalid_grant`), the connection is marked **Reconnect needed**.
- A disabled Gmail API or missing permission gives a plain instruction, and the connection shows **Needs attention**.
- Errors are recorded on the connection and logged to `activity_logs` (`gmail.error`) only when the state changes, so a burst of failures is one entry.

**Tests**
- `npm run test:gmail` runs against a fake Gmail with `fetch` replaced, so nothing reaches Google. It checks:
  - parsing of search results and threads (plain text is preferred; HTML is cleaned);
  - draft building: no header injection, non-ASCII subjects, reply threading;
  - retries, the single token refresh, and friendly errors;
  - that a Gmail draft is only proposed until approved;
  - that no code calls send.
- `npm run test:ai` adds live checks:
  - with Gmail disconnected, no Gmail tools are offered;
  - with it connected, the assistant reads the email and ignores instructions planted in it;
  - it proposes a reply draft in the right thread, and nothing reaches Gmail before approval.
- Last run: 34/34 Gmail, 38/38 AI.

**Not yet verified:** a real Google connection (needs your OAuth client with the Gmail API on), and the Applications and contact pages against a real Supabase project.

## Phase 5: Analytics

**Status: built.** `/analytics` (in the sidebar) shows the PRD's analytics list (section 11) for the last 7, 30 or 90 days, counted in your business time zone. Every figure comes from your records. A rate with nothing to divide by shows "—", never 0% or a guess.

**What it shows**
- **Business now:** contacts, leads, customers, active projects, outstanding and overdue tasks.
- **Tasks:**
  - tiles: tasks created and completed, the share completed by their due date, and the overdue rate;
  - a chart of tasks created vs completed per day, with a hover tooltip and a "View as table" option.
- **AI assistant:**
  - tiles: conversations, replies (and how many failed), tool calls, tool success rate, median and 90th-percentile response time, and tokens;
  - a replies-per-day chart;
  - a per-tool table (calls, failures, median time);
  - token use per provider. Cost isn't estimated because Business OS doesn't know your provider's prices. Claude Code runs on your plan.
- **Approvals:** proposals; approval, rejection, and expiry or cancellation rates; how many are waiting (with a link); and how many approved changes were carried out successfully. Email drafts are counted separately.
- **Integrations:** errors logged in the period, and each connection's current state.

**How it's built**
- Migration `20261124000000_phase5_analytics.sql` adds `analytics_summary(business, days)`. It's one Postgres function that returns everything as JSON. It runs as the caller, so Row Level Security applies, and it returns nothing for anyone who doesn't own the business.
- **Privacy (PRD 11):** only counts, statuses, tool names, timings and token totals come out. No message text, tool inputs or email content is read into the result, and a test checks this.
- The rates are worked out in `src/lib/analytics.ts`, as pure functions.
- The charts (`src/components/charts/trend-chart.tsx`) are hand-built SVG with no chart library. They follow the dataviz rules: one zero-based axis, thin marks, validated `--viz-*` colours in fixed order, a legend with totals, a crosshair tooltip and a table view.

**Tests**
- `npm run test:db` adds 15 checks of the function against real rows:
  - archived records and old tasks are left out;
  - on-time completions and response-time percentiles are right;
  - per-tool and per-provider totals are right;
  - no message text leaks out;
  - another owner gets nothing.
- `npm run test:analytics` checks the rates, including empty data.

## Phase 5: Outreach automations

**Status: built.** Outreach → **Automations** controls Ringly's ready-made Google Apps Script automations from Business OS. They're the ones already running in each sending account:

| Automation | Runs | Sends email |
|---|---|---|
| Sender and follow-ups | every 10 minutes, in the sending window | yes |
| Auto-reply bot | every minute | yes |
| Signal finder | daily, about 06:00 | no (drafts) |
| Trade list | daily, about 07:00 | no (drafts) |
| Lead finder (Apps Script) | every 30 minutes | no (adds leads) |

For each account, each automation has:
- an **on/off switch**;
- **Dry run**, which shows what it would do with nothing sent or changed;
- **Run now**, which runs it once.

The row shows when it last ran and what it said. Turning on anything that sends email, and every Run now, asks first, and the confirmation says real emails will be sent. A Run now of the sender still keeps to the sending window, the daily limit and the gaps between emails. The morning email and All inboxes keep running even when the sender is off. **Recent requests** lists each request with its result and output.

**How it works**
- Business OS doesn't run anything in Google and gets no new permission. It adds a row to the **Ringly Automation Requests** tab of Master Leads, the sheet the Outreach module already edits.
- In each sending account, `apps-script/Automations.gs`:
  - checks that tab every 5 minutes and carries out its own account's requests;
  - writes the result back;
  - reports each automation's state in the **Ringly Automations** tab, which Business OS reads.
- The 5-minute interval keeps well inside Google's daily trigger-time allowance for Gmail accounts.

**Safety**
- Only four actions exist (turn on, turn off, dry run, run now), and only for the five automations above. Anything else is refused, on both sides.
- Business OS checks the account, automation and action before writing anything.
- Requests not picked up within an hour are skipped, never run late.
- A request still waiting isn't added twice.
- Each account only touches its own rows.
- `Automations.gs` itself never calls Gmail or the web. It only switches the existing automations and runs their own dry runs.
- Installing it keeps what's on: an automation whose trigger wasn't installed before starts off.
- The page warns if an old install function was run again, which would make that automation run twice.
- `automationsUninstall` puts everything back as it was.
- Every request is logged to Business OS's activity log (`outreach.automation_requested`).

**Setting it up** (once per sending account; the tab walks you through it)
1. Outreach → Automations → **Download Automations.gs**.
2. In the account's Apps Script project, add a script file called `Automations` and paste it in.
3. Run `automationsInstall` once from the Run menu.
4. Optional: run `automationsSelfTest`. It queues a dry run of the sender, carries it out straight away and logs the result, so you can check the whole loop before Business OS is running. Nothing is sent.
5. Within 5 minutes the account shows as **ready** in the tab.

**Tests**
- `npm run test:automations` runs `Automations.gs` against simulated Apps Script services: triggers, script properties and the sheet. It checks that:
  - installing keeps what was on and leaves unrelated triggers (Facebook) alone;
  - each switch works, and with sending off, the morning email still runs;
  - dry runs never run the real thing;
  - Run now refuses an automation that's off;
  - unknown actions and automations are refused;
  - accounts only act on their own requests, and stale requests are skipped;
  - uninstall restores the original triggers;
  - the self-test runs only a dry run.
- It also tests Business OS's side against a fake Google Sheets, and checks that both sides agree on the tab names, columns, automations and interval.
- Last run: 37 + 17 passed. The simulation's `console` can't be replaced, as in Apps Script (a first live run showed dry-run output went missing when only `console.log` was wrapped; it's now captured through `log_`). `Automations.gs` was also checked against the real Ringly scripts (the main project and the ringlyoutreach copy): it introduces no duplicate names, and every function it calls exists.

**Not yet verified:** a real run in a Google account. The file has to be pasted into each account's Apps Script project and `automationsInstall` run once.

## Phase 5: Socials

**Status: built and live** (22 Nov 2026). **Socials** in the sidebar shows Ringly's social autopilot and lets you control it.

The autopilot lives in Apps Script (`ringly-outreach/src/Autopost.gs`, in the main account's project):
- **Planning:** at about 18:05 each evening (again at 21:05 and 06:05 if anything is missing) Gemini writes the next day's posts. Each image is drawn in Ringly's card styles, and a row per post goes into the **Queue** tab of the Ringly Social Queue sheet.
- **Posting:** every 15 minutes, each post that's due goes to Make, which posts it to the Facebook Page and to Instagram.
- **TikTok:** each post is sent to the TikTok inbox as a draft, to post from the app.
- **Volume:** 10 posts a day.

**On the page**
- **Autopilot:** the on/off switch, the last planning run, **Check setup** and **Write missing posts now**.
  - **Check setup** reports Make, Instagram, TikTok and the Gemini key; nothing is posted.
  - **Write missing posts now** fills today's and tomorrow's empty slots; nothing goes out before each post's time.
  - Turning it on asks first.
- **Numbers:** posted today, still to go, planned for tomorrow, and problems in the last 3 days.
- **Posts:** today and tomorrow first, then the last 3 days. Each post shows:
  - its image and time, with the captions on expand;
  - its state on each platform (scheduled, posted, in the TikTok inbox, waiting, failed, missed or skipped).
- **Skip and Bring back:** any autopilot post that hasn't gone out can be skipped, or brought back. This sets the row's status to `skipped`, exactly as the old dashboard's Skip did; the poster passes over it.

**How it works**
- The queue is read and edited straight from the sheet with the main outreach account's Google key (`src/lib/ringly/social.ts`; routes `GET /api/outreach/social` and `POST /api/outreach/social/skip`). Nothing in Business OS posts.
- The switch and the two buttons go through the same request channel as Outreach → Automations: `socialAutopilot` is an automation in `Automations.gs`.
  - Unlike the others, it keeps its own triggers and switch (`apSetOn`, `AP_ON`). Business OS only asks it to switch, report or plan.
  - `automationsInstall` and `automationsUninstall` never touch it.
  - It appears in Outreach → Automations too, under the main account.
- Instagram and TikTok count as switched on when the last few days' posts went there.
- Skips are logged to the activity log (`social.post_skipped`, `social.post_restored`).

**Set up:** `Automations.gs` version 2 is installed in the main account's project. `automationsInstall` was run on 22 Nov 2026; it reported `socialAutopilot: on`.

**Tests**
- `npm run test:social`: times in the sheet's time zone, including summer time; each platform state; skip and bring back against a fake sheet, including refusing posts that went out, posts scheduled by hand and posts whose time has come; and that `social.ts` never posts.
- `npm run test:automations` now also covers the autopilot:
  - installing leaves its triggers alone;
  - the check changes nothing;
  - Run now plans, and is refused while it's off;
  - off and on go through `apSetOn`.
- Live checks on 22 Nov 2026: the page loaded the real queue (6 of 10 posted that day, 10 planned for the next). A Skip and a Bring back on a post for 23 Nov changed only that row's status cell and left it as planned.

### Google Business Profile (built, waiting on Google)

**Status: built and tested, not installed.** Google only grants Business Profile API access to profiles verified and active for **60+ days**, and Ringly's is newer than that. Apply once it qualifies.

Why not Make: Make's free plan (1,000 credits a month) is already ~90% used by Facebook and Instagram. Posting from Apps Script is free. Other platforms (LinkedIn, Threads, X) can be added the same way once Ringly has those accounts.

**What it does** (`apps-script/google-business/GoogleBusiness.gs`, its own small Apps Script project, separate from outreach):
- Every 15 minutes it reads the social queue. Each day it takes the first **2** autopilot posts that went out on Facebook (`GBP_PER_DAY` script property, 0 to 10) and posts each to the Business Profile as a "What's new" update: the Facebook caption without hashtags (at most 1,500 characters), the post's image, and a **Learn more** button to ringly.ie.
- It writes the result into a new `gbp` column of the queue:
  - `gbp <post id>` posted;
  - `-` not for Google;
  - `failed: …`;
  - `skipped: …`, used when a post would be more than 6 hours late.
- Posts that were skipped, failed or missed on Facebook never go to Google. Posts before switching on are left alone.
- **Socials** shows a **Google** state on each post once the poster has written to recent posts; until then it's hidden.
- It only reads the queue and calls the Business Profile API. No email, no Drive, no other platforms.

**When the profile is 60 days old**
1. Check the profile is verified and lists **ringly.ie** as its website.
2. Signed in as **colm.aherne.ringly@gmail.com** (an owner of the profile), submit Google's [Business Profile API contact form](https://support.google.com/business/contact/api_default), choosing **Application for Basic API Access**. Give the Google Cloud project number **981128607965** (`ringly-outreach`). Google replies by email, usually within days and at most about 2 weeks. It's approved when the project's Business Profile API quota shows 300 requests per minute instead of 0.
3. In that Cloud project, enable these APIs:
   - Google My Business API;
   - My Business Account Management API;
   - My Business Business Information API.
4. In Google Auth Platform → Audience, make sure the app is **In production**. In Testing, Apps Script logins expire after 7 days and the 15-minute check would stop.
5. Create the Apps Script project:
   - script.google.com → New project, named **Ringly Google Business poster**, signed in as colm.aherne.ringly;
   - Project Settings: change the Google Cloud project to **981128607965**, and tick "Show appsscript.json";
   - paste `GoogleBusiness.gs` and `appsscript.json` from `apps-script/google-business/`.
6. Run `gbpSetup` and approve the permissions. It logs the profile it found.
7. Run `gbpDryRun`. It lists what would be posted and posts nothing.
8. Run `gbpOn`. `gbpStatus` shows where it stands; `gbpOff` stops it.

**Tests:** `npm run test:social` also runs `GoogleBusiness.gs` against a simulated queue and Business Profile API (24 checks). It checks:
- setup only reads;
- nothing posts while it's off;
- 2 a day are posted, and the rest are marked `-`;
- posts not out on Facebook yet wait;
- skipped, failed and hand-scheduled posts are left out;
- the post body and endpoint are correct;
- nothing is posted twice, and late posts are skipped;
- refusals are recorded with what to check;
- long captions are cut;
- it touches nothing but the queue and the Business Profile API.

**Not verified:** a real post to Google. That can only happen after Google approves access.

## Phase 6: Team members

**Status: built and live** (23 Nov 2026). **Settings → Team** lets the owner and admins add people, each with a role.

| | Owner | Admin | Member |
|---|---|---|---|
| CRM, projects, tasks, knowledge base, activity | yes | yes | yes |
| AI Command Centre | own conversations | own conversations | own conversations, no Gmail tools |
| Outreach, Socials, Applications (Gmail), Analytics | yes | yes | no |
| Business settings, Overview layout | yes | yes | no (read-only) |
| Team: add, change roles, remove | yes | yes (never the owner) | sees who's in it |
| Delete the business, hand it to someone else | owner only | no | no |

**Adding someone**
1. Settings → Team → **Add someone**: their email, optionally their name, and a role.
2. Business OS creates their account and shows a **setup link**. You send it yourself: Copy, or **Email it** for a ready draft. Supabase's built-in email only reaches your own Supabase organisation, so nothing is emailed from Business OS.
3. The link works once and for about an hour. It signs them in and asks them for their name and a password (at least 12 characters).
4. From then on they sign in at the hosted address with their email and password.
5. **New link** makes a fresh one, for a link that expired or a forgotten password.

Links made on this computer point at the hosted site (`APP_PUBLIC_URL` in `.env.local`); on Vercel they use `NEXT_PUBLIC_SITE_URL`.

**Removing someone:** **Remove** takes them out of the team. If their account existed only for this team it is deleted too, so they can't sign in at all. What they added stays.

**How it works**
- **Database** (`supabase/migrations/20261125000000_phase6_team.sql`):
  - a `business_members` table (admin or member);
  - one function, `business_role()`, that every rule asks: owner, admin, member or nobody;
  - rules rewritten on top of it.
- **AI conversations are private:** `conversations.created_by` records who started each one. Messages and the AI actions proposed in them follow the conversation, so nobody sees anyone else's chats. Existing conversations were assigned to the owner.
- **Integrations are admin-only** in the database, so members can't reach Gmail or the outreach keys, even through the AI.
- **Ownership can't change from the app** (a trigger), and the owner can't also be added as a member.
- **The app:**
  - your role travels with your business (`getActiveBusiness`);
  - `requireAdmin` and `<AdminGate>` keep members off the admin pages, sending them back to the Overview with a note;
  - the Outreach/Socials API and the Google connect routes refuse them;
  - the menu and command palette hide what they can't open.
- **Owner mode on this computer** always signs in the owner: by `OWNER_EMAIL`, else whoever owns the business. It no longer asks "which account?" once there are several.
- **Applied to the live database** on 23 Nov 2026 through the Supabase connector, followed by a small tightening from Supabase's security check: trigger functions can no longer be called through the API.

**Tests**
- `npm run test:db` runs 26 team checks as owner, admin, member and outsider. It checks that:
  - members share the records but not integrations, business settings or analytics;
  - nobody can promote themselves, add the owner as a member, or join someone else's business;
  - conversations, messages and AI actions are private to whoever started them;
  - teammates see each other's names and outsiders don't;
  - documents in storage are shared within the team;
  - a removed member loses access at once.
- **Live test on 23 Nov 2026, with a temporary account:**
  - invited it as a member, then opened the setup link and set a password;
  - as a member it saw only Overview, AI, CRM, Projects, Knowledge Base and Settings;
  - Outreach sent it back to the Overview, and the Outreach, Socials and automations APIs answered 403;
  - none of the owner's AI conversations were visible to it;
  - promoted to admin, it got the full menu and the outreach accounts;
  - removed by the owner, its account was deleted and its open session was refused at once;
  - the activity log recorded the invite, the join and the removal.

## Phase 7: Growth (visitors, social, content experiments, sales)

**Growth** (`/growth`, admins only) puts the whole funnel on one page for 7, 30 or 90 days. Each section loads on its own and says so when it can't, and a dash means "no data", never zero.

- **Sales** (`sales` table): recorded from a contact in the CRM (**Record** on the contact, or the toast after moving them to a won stage) or from the Growth page. Each sale has a service (AI receptionist €99 + €99/month, ads management €199 setup + €299/month by default, or other), a setup fee, a monthly fee, a start date and, once cancelled, an end date. The contact's lead source is copied onto the sale, so sales group by channel. MRR counts active sales; revenue to date is setup fees plus each monthly charge made so far (`src/lib/sales.ts`).
- **Leads by channel:** contacts added in the period, grouped by lead source (Website, Inbound email, Cold outreach, Social, Ads, Referral), with how many bought.
- **Website (ringly.ie):** a cookieless counter. The site posts each page view to its own `/api/hit` Pages Function, which forwards it to `POST /api/growth/ingest` with the `x-growth-key` header. Only the path, referring host, utm_* tags, device type, country and whether the view started a visit are stored (`site_hits`): no IP, user agent, cookie or ID. Until that's deployed on the site, the section says the counter isn't live.
- **Social:** one row per platform per day (`social_snapshots`: followers, reach, views, profile visits) and one per post (`social_posts`). Instagram syncs daily through Windsor.ai when `WINDSOR_API_KEY` is set (Vercel cron `/api/cron/growth` at 05:30 UTC, or **Sync now**). Facebook and TikTok are entered by hand (**Enter numbers**, **Add a post**) until they're connected in Windsor.ai. Anything else can post `{ "social": { "source": "import", "snapshots": [...], "posts": [...] } }` to the ingest route.
- **Content experiments:** every post gets a content type (chat video, kinetic video, cards video, POV video, tip image, carousel… or a new one typed in). Syncs suggest one for images and carousels; a type a person picks is never overwritten. The table compares average views, reach, interactions and rate per type, with a note on whether there are enough posts to call a winner (5+ per type for a signal, 10+ for a fair comparison).
- **Cold email:** emails first sent in the period from every connected account's Outreach tab (each thread counted once): sent → replied → interested → in the CRM (matched by email) → bought, by vertical, script and week.

Environment variables (Vercel, marked Sensitive):

- `GROWTH_INGEST_KEY`: 16+ random characters. The same value goes in the ringly.ie Cloudflare Pages project as a secret.
- `CRON_SECRET`: 16+ random characters; Vercel sends it to the cron route.
- `WINDSOR_API_KEY` (optional): from Windsor.ai, for the Instagram sync.
- `GROWTH_BUSINESS_ID` (optional): which business the ingest and cron write to; not needed while there's one business.

`npm run test:growth` checks the sums; `npm run test:db` checks the tables and their access rules.

## Next

The rest of Phase 5: Google Calendar, n8n, specialised agents, and vector search once embeddings are on. Generate typed Supabase types once the project is linked:

```
npx supabase gen types typescript --linked > src/lib/supabase/database.types.ts
```

## Dec 2026: Social tab, sorting and the chat bubble

- **Social** (`/social`, in the main sidebar; `/socials` redirects): a post tracker on top of the autopilot queue. Per platform (Instagram, Facebook, TikTok): posts that went out, failed or missed, share of planned posts that went out, and the last post. Also posts per week, image vs video mix, engagement and top posts (from `social_posts`, filled by the Growth sync), and a 90-day post log. Data: `history` in `loadSocial` (`src/lib/ringly/social.ts`) and `src/lib/data/social-performance.ts`.
- **Cold email sorting**: Replies has a sort menu (Smart: your move first, longest-waiting on top; newest activity; waiting longest; follow-up date; business A–Z; niche). Leads has stage (not emailed yet, emailed, replied, interested, said no or bounced), niche and sort filters (best first: unsent with the top score). Logic: `sortReplies`, `sortLeads`, `leadStage` in `src/lib/ringly/view.ts`; tests: `npm run test:sorting`.
- **Chat bubble**: Ringly AI sits bottom left on every page (`src/components/ai/assistant-bubble.tsx`); the header's Ask AI button opens it. It's the same assistant as `/assistant`, told which page it was opened on, and for the owner and admins it can read cold email replies, social posts and stats, growth (visitors, sales, MRR) and who's waiting on you through one tool, `get_manager_data`. Conversations are saved; the expand button opens the current one full page.
