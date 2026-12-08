// Applies the Business OS migration to PGlite (Postgres 17 in WASM) with
// minimal Supabase stubs, then exercises RLS and constraints.
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";

// Apply every migration in order, as Supabase would.
const migrationsDir = new URL("../migrations/", import.meta.url);
let sql = fs
  .readdirSync(migrationsDir)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => fs.readFileSync(new URL(f, migrationsDir), "utf8"))
  .join("\n\n");

// pgvector is not bundled with PGlite: substitute a plain array type and skip the ANN index.
sql = sql
  .replace(/create extension if not exists vector with schema extensions;/, "")
  .replace(/extensions\.vector\(1536\)/g, "double precision[]")
  .replace(/create index document_chunks_embedding_idx[\s\S]*?;\n/, "");

const db = new PGlite();

await db.exec(`
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema extensions;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  create function storage.foldername(name text) returns text[] language sql immutable as
    $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  alter table storage.objects enable row level security;
  grant usage on schema storage to authenticated;
  grant select, insert, update, delete on storage.objects to authenticated;
  grant usage on schema public to anon, authenticated;
`);

try {
  await db.exec(sql);
} catch (e) {
  console.log("✘ migration failed:", e.message, e.where ?? "", e.position ? `@${e.position}` : "");
  process.exit(1);
}
console.log("✔ migration applied");

const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";
await db.exec(`
  insert into auth.users (id, email) values ('${A}', 'a@example.test'), ('${B}', 'b@example.test');
`);

let failures = 0;
const check = (label, ok, detail = "") => {
  console.log(`${ok ? "✔" : "✘"} ${label}${detail ? " — " + detail : ""}`);
  if (!ok) failures++;
};

async function as(user, fn) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${user ?? ""}', false);`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role;`);
  }
}
async function expectError(label, fn) {
  try {
    await fn();
    check(label, false, "expected an error");
  } catch (e) {
    check(label, true, e.message.split("\n")[0]);
  }
}

const profiles = await db.query(`select count(*)::int n from public.profiles`);
check("signup trigger creates profiles", profiles.rows[0].n === 2);

const bizA = await as(A, () =>
  db.query(`insert into public.businesses (owner_id, name) values ($1, 'Acme') returning id`, [A]),
);
const bidA = bizA.rows[0].id;
const bizB = await as(B, () =>
  db.query(`insert into public.businesses (owner_id, name) values ($1, 'Beta') returning id`, [B]),
);
const bidB = bizB.rows[0].id;

await expectError("cannot create a business owned by someone else", () =>
  as(A, () => db.query(`insert into public.businesses (owner_id, name) values ($1, 'Spoof')`, [B])),
);

const stages = await as(A, () => db.query(`select name from public.pipeline_stages order by position`));
check("default pipeline seeded (9 stages, owner-visible only)", stages.rows.length === 9, stages.rows.map((r) => r.name).join(" → "));

const contact = await as(A, () =>
  db.query(
    `insert into public.contacts (business_id, first_name, email, stage_id)
     values ($1, 'Ada', 'ada@example.test', (select id from public.pipeline_stages where business_id = $1 and name = 'New'))
     returning id`,
    [bidA],
  ),
);
const cidA = contact.rows[0].id;

const seenByB = await as(B, () => db.query(`select * from public.contacts`));
check("RLS: B cannot see A's contacts", seenByB.rows.length === 0);

const anonSees = await as(null, () => db.query(`select * from public.contacts`)).catch((e) => ({ rows: [], err: e.message }));
check("RLS: no-session user sees no contacts", anonSees.rows.length === 0);

await expectError("RLS: B cannot insert into A's business", () =>
  as(B, () => db.query(`insert into public.contacts (business_id, first_name) values ($1, 'Mallory')`, [bidA])),
);

const upd = await as(B, () => db.query(`update public.contacts set notes = 'pwned' where id = $1`, [cidA]));
check("RLS: B cannot update A's contact", upd.affectedRows === 0);

await expectError("composite FK: B's task cannot link to A's contact", () =>
  as(B, () => db.query(`insert into public.tasks (business_id, title, contact_id) values ($1, 'x', $2)`, [bidB, cidA])),
);

await as(A, () =>
  db.query(`insert into public.interactions (business_id, contact_id, type, description, occurred_at) values ($1, $2, 'call', 'Intro call', now() - interval '1 day')`, [bidA, cidA]),
);
const touched = await as(A, () => db.query(`select last_interaction_at from public.contacts where id = $1`, [cidA]));
check("interaction updates contact.last_interaction_at", touched.rows[0].last_interaction_at !== null);

const proj = await as(A, () =>
  db.query(`insert into public.projects (business_id, contact_id, name, status) values ($1, $2, 'Website', 'active') returning id`, [bidA, cidA]),
);
const pid = proj.rows[0].id;
await as(A, () =>
  db.query(
    `insert into public.tasks (business_id, project_id, title, due_date, status) values
       ($1, $2, 'Overdue one', current_date - 3, 'todo'),
       ($1, $2, 'Done one',    current_date - 3, 'completed'),
       ($1, $2, 'Future one',  current_date + 3, 'in_progress')`,
    [bidA, pid],
  ),
);
const ov = await as(A, () => db.query(`select title, is_overdue, completed_at is not null as has_completed_at from public.task_overview order by title`));
check(
  "task_overview.is_overdue only flags open past-due tasks",
  ov.rows.map((r) => `${r.title}:${r.is_overdue}`).join(",") === "Done one:false,Future one:false,Overdue one:true",
);
check("completed task gets completed_at automatically", ov.rows.find((r) => r.title === "Done one").has_completed_at === true);

await as(A, () => db.query(`update public.tasks set status = 'todo' where title = 'Done one'`));
const reopened = await as(A, () => db.query(`select completed_at from public.tasks where title = 'Done one'`));
check("reopening a task clears completed_at", reopened.rows[0].completed_at === null);

const po = await as(A, () => db.query(`select progress, task_count from public.project_overview where id = $1`, [pid]));
check("project_overview progress computed", po.rows[0].task_count === 3 && po.rows[0].progress === 0, JSON.stringify(po.rows[0]));

// Contact deletion keeps project/task rows but nulls only the contact link.
await as(A, () => db.query(`delete from public.contacts where id = $1`, [cidA]));
const afterDel = await as(A, () => db.query(`select contact_id, business_id from public.projects where id = $1`, [pid]));
check("deleting a contact nulls project.contact_id but keeps business_id", afterDel.rows[0].contact_id === null && afterDel.rows[0].business_id === bidA);

// Documents + chunks cascade.
const doc = await as(A, () =>
  db.query(`insert into public.documents (business_id, title, source, body) values ($1, 'SOP', 'note', 'Do the thing') returning id`, [bidA]),
);
await as(A, () => db.query(`insert into public.document_chunks (business_id, document_id, chunk_index, content) values ($1, $2, 0, 'Do the thing')`, [bidA, doc.rows[0].id]));
await as(A, () => db.query(`delete from public.documents where id = $1`, [doc.rows[0].id]));
const chunksLeft = await db.query(`select count(*)::int n from public.document_chunks`);
check("deleting a document deletes its chunks", chunksLeft.rows[0].n === 0);

// AI actions: approval required before success; no delete.
const act = await as(A, () =>
  db.query(`insert into public.ai_actions (business_id, tool_name, permission_level, description, status) values ($1, 'create_task', 'execute', 'Create task', 'pending_approval') returning id`, [bidA]),
);
await expectError("ai_actions: cannot succeed without approval", () =>
  as(A, () => db.query(`update public.ai_actions set status = 'succeeded', executed_at = now() where id = $1`, [act.rows[0].id])),
);
await expectError("ai_actions: owner cannot delete audit rows", () =>
  as(A, () => db.query(`delete from public.ai_actions where id = $1`, [act.rows[0].id])),
);

// Activity logs append-only.
await as(A, () => db.query(`insert into public.activity_logs (business_id, actor_type, action) values ($1, 'user', 'test')`, [bidA]));
await expectError("activity_logs: owner cannot update", () =>
  as(A, () => db.query(`update public.activity_logs set action = 'x'`)),
);

// Integration secrets unreachable from client roles.
await expectError("integration_secrets: authenticated role has no access", () =>
  as(A, () => db.query(`select * from public.integration_secrets`)),
);

// Storage policies.
await as(A, () => db.query(`insert into storage.objects (bucket_id, name) values ('documents', $1)`, [`${bidA}/doc1/file.pdf`]));
await expectError("storage: B cannot upload into A's folder", () =>
  as(B, () => db.query(`insert into storage.objects (bucket_id, name) values ('documents', $1)`, [`${bidA}/doc2/evil.pdf`])),
);
const bObjects = await as(B, () => db.query(`select * from storage.objects`));
check("storage: B cannot list A's files", bObjects.rows.length === 0);

// ---------------------------------------------------------------------------
// Phase 2
// ---------------------------------------------------------------------------
await expectError("pipeline: duplicate stage position rejected at commit", () =>
  as(A, () => db.query(`insert into public.pipeline_stages (business_id, name, position) values ($1, 'Dup', 10)`, [bidA])),
);

// Swapping two stage positions in one transaction works (deferrable constraint).
await as(A, async () => {
  await db.exec(`begin`);
  await db.query(`update public.pipeline_stages set position = 20 where business_id = $1 and name = 'New'`, [bidA]);
  await db.query(`update public.pipeline_stages set position = 10 where business_id = $1 and name = 'Researching'`, [bidA]);
  await db.exec(`commit`);
});
const order = await as(A, () =>
  db.query(`select name from public.pipeline_stages where business_id = $1 order by position limit 2`, [bidA]),
);
check("pipeline: stages can swap positions atomically", order.rows.map((r) => r.name).join(",") === "Researching,New");

const kb = await as(A, () =>
  db.query(
    `insert into public.documents (business_id, title, source, body)
     values ($1, 'Refund policy', 'note', 'Customers may request a refund within 30 days of purchase.')
     returning id`,
    [bidA],
  ),
);
await as(A, () =>
  db.query(
    `insert into public.document_chunks (business_id, document_id, chunk_index, content)
     values ($1, $2, 0, 'Refunds are processed within five business days by the finance team.')`,
    [bidA, kb.rows[0].id],
  ),
);
const hits = await as(A, () => db.query(`select title, snippet from public.search_documents($1, 'refunds processed', 10)`, [bidA]));
check(
  "search_documents finds a document via its chunks",
  hits.rows.length === 1 && hits.rows[0].title === "Refund policy",
  hits.rows[0]?.snippet,
);
const hitsB = await as(B, () => db.query(`select * from public.search_documents($1, 'refund', 10)`, [bidA]));
check("search_documents: another owner gets nothing for A's business", hitsB.rows.length === 0);
const noHit = await as(A, () => db.query(`select * from public.search_documents($1, 'zebra', 10)`, [bidA]));
check("search_documents: no false positives", noHit.rows.length === 0);

// delete_project: with tasks, and RLS stops another owner.
const p2 = await as(A, () => db.query(`insert into public.projects (business_id, name) values ($1, 'Temp') returning id`, [bidA]));
await as(A, () => db.query(`insert into public.tasks (business_id, project_id, title) values ($1, $2, 't1'), ($1, $2, 't2')`, [bidA, p2.rows[0].id]));
const byB = await as(B, () => db.query(`select public.delete_project($1, true) as ok`, [p2.rows[0].id]));
const stillThere = await as(A, () => db.query(`select count(*)::int n from public.tasks where project_id = $1`, [p2.rows[0].id]));
check("delete_project: another owner deletes nothing", byB.rows[0].ok === false && stillThere.rows[0].n === 2);
const byA = await as(A, () => db.query(`select public.delete_project($1, true) as ok`, [p2.rows[0].id]));
const gone = await as(A, () => db.query(`select count(*)::int n from public.tasks where title in ('t1','t2')`));
check("delete_project: owner deletes project and its tasks", byA.rows[0].ok === true && gone.rows[0].n === 0);

// ---------------------------------------------------------------------------
// Phase 4: the AI action lifecycle is enforced by the database
// ---------------------------------------------------------------------------
const newAction = (status = "pending_approval", level = "execute", required = true) =>
  as(A, () =>
    db.query(
      `insert into public.ai_actions (business_id, tool_name, permission_level, description, input_data, status, approval_required, executed_at)
       values ($1, 'create_task', $3::public.ai_permission_level, 'Create a task', '{"args":{"title":"x"}}', $2::public.ai_action_status, $4::boolean,
               case when $2::text = 'succeeded' then now() end) returning id`,
      [bidA, status, level, required],
    ),
  );
const guarded = async (label, fn, re) => {
  try {
    await fn();
    check(label, false, "expected an error");
  } catch (e) {
    check(label, re.test(e.message), e.message.split(String.fromCharCode(10))[0]);
  }
};
await guarded("lifecycle: an execute action can't be inserted already approved or done", () => newAction("succeeded"), /must start as a proposal/);
await guarded("lifecycle: an execute action can't skip approval", () => newAction("pending_approval", "execute", false), /always need approval/);
const prep = await newAction("succeeded", "prepare", false);
check("lifecycle: a prepare-level draft may be stored as done", !!prep.rows[0]?.id);

const a1 = (await newAction()).rows[0].id;
await expectError("lifecycle: pending can't jump to executing", () =>
  as(A, () => db.query(`update public.ai_actions set status = 'executing', approved_at = now() where id = $1`, [a1])),
);
await expectError("lifecycle: inputs can't change after proposal", () =>
  as(A, () => db.query(`update public.ai_actions set input_data = '{"args":{"title":"evil"}}' where id = $1`, [a1])),
);
await as(A, () => db.query(`update public.ai_actions set status = 'approved', approved_at = now() where id = $1`, [a1]));
const claim1 = await as(A, () => db.query(`update public.ai_actions set status = 'executing' where id = $1 and status = 'approved' returning id`, [a1]));
const claim2 = await as(A, () => db.query(`update public.ai_actions set status = 'executing' where id = $1 and status = 'approved' returning id`, [a1]));
check("lifecycle: only one runner can claim an approved action", claim1.rows.length === 1 && claim2.rows.length === 0);
await as(A, () => db.query(`update public.ai_actions set status = 'succeeded', executed_at = now(), result = '{"ok":true}' where id = $1`, [a1]));
await expectError("lifecycle: a finished action never changes status", () =>
  as(A, () => db.query(`update public.ai_actions set status = 'failed' where id = $1`, [a1])),
);
await expectError("lifecycle: nor its result", () =>
  as(A, () => db.query(`update public.ai_actions set result = '{"forged":true}' where id = $1`, [a1])),
);
const a2 = (await newAction()).rows[0].id;
await as(A, () => db.query(`update public.ai_actions set status = 'rejected', rejected_at = now() where id = $1`, [a2]));
await expectError("lifecycle: a rejected action can't be approved later", () =>
  as(A, () => db.query(`update public.ai_actions set status = 'approved', approved_at = now() where id = $1`, [a2])),
);
const seenByB2 = await as(B, () => db.query(`select id from public.ai_actions`));
check("lifecycle: another owner sees none of A's actions", seenByB2.rows.length === 0);

// The service role (the server's admin client) can use the provider-key table; signed-in users can't.
{
  const priv = await db.query(
    `select has_table_privilege('service_role', 'public.integration_secrets', 'SELECT,INSERT,UPDATE,DELETE') as svc,
            has_table_privilege('authenticated', 'public.integration_secrets', 'SELECT') as auth,
            has_table_privilege('anon', 'public.contacts', 'SELECT') as anon`,
  );
  const p = priv.rows[0];
  check("grants: service role can manage provider keys, users and visitors can't", p.svc === true && p.auth === false && p.anon === false, JSON.stringify(p));
}

// ---------------------------------------------------------------------------
// Phase 5: analytics_summary computes the PRD 11 metrics from real rows
// ---------------------------------------------------------------------------
const C = "33333333-3333-3333-3333-333333333333";
await db.exec(`insert into auth.users (id, email) values ('${C}', 'c@example.test');`);
const bidC = (await as(C, () => db.query(`insert into public.businesses (owner_id, name) values ($1, 'Gamma') returning id`, [C]))).rows[0].id;
await as(C, async () => {
  await db.query(
    `insert into public.contacts (business_id, first_name, contact_type, archived_at) values
       ($1, 'L1', 'lead', null), ($1, 'L2', 'lead', null), ($1, 'C1', 'customer', null), ($1, 'Old', 'lead', now())`,
    [bidC],
  );
  await db.query(`insert into public.projects (business_id, name, status) values ($1, 'Live', 'active'), ($1, 'Idea', 'planning')`, [bidC]);
  const today = `public.business_today($1)`;
  await db.query(
    `insert into public.tasks (business_id, title, status, due_date) values
       ($1, 'on time', 'completed', ${today}),
       ($1, 'late', 'completed', ${today} - 3),
       ($1, 'overdue', 'todo', ${today} - 1),
       ($1, 'upcoming', 'todo', ${today} + 1),
       ($1, 'someday', 'todo', null)`,
    [bidC],
  );
  await db.query(
    `insert into public.tasks (business_id, title, status, created_at, completed_at) values ($1, 'long ago', 'completed', now() - interval '40 days', now() - interval '40 days')`,
    [bidC],
  );
  const conv = (await db.query(`insert into public.conversations (business_id, title) values ($1, 'Chat') returning id`, [bidC])).rows[0].id;
  await db.query(
    `insert into public.messages (business_id, conversation_id, role, content, metadata) values
       ($1, $2, 'user', 'secret question', '{}'),
       ($1, $2, 'assistant', 'a', '{"provider":"claude-code","durationMs":2000,"usage":{"input":100,"output":20},"tools":[{"name":"search_contacts","ok":true,"ms":100,"input":{"q":"private"}},{"name":"create_task","ok":false,"ms":50}]}'),
       ($1, $2, 'assistant', 'b', '{"provider":"claude-code","durationMs":4000,"usage":{"input":50,"output":10},"tools":[{"name":"search_contacts","ok":true,"ms":300}]}'),
       ($1, $2, 'assistant', '', '{"provider":"claude-code","durationMs":999,"error":"No AI"}')`,
    [bidC, conv],
  );
  await db.query(
    `insert into public.ai_actions (business_id, tool_name, permission_level, description, status, approval_required, executed_at) values
       ($1, 'create_task', 'execute', 'a', 'pending_approval', true, null),
       ($1, 'create_task', 'execute', 'b', 'pending_approval', true, null),
       ($1, 'prepare_email', 'prepare', 'c', 'succeeded', false, now())`,
    [bidC],
  );
  await db.query(`update public.ai_actions set status = 'rejected', rejected_at = now() where business_id = $1 and description = 'b'`, [bidC]);
  await db.query(`insert into public.activity_logs (business_id, actor_type, action) values ($1, 'integration', 'gmail.error'), ($1, 'user', 'task.created')`, [bidC]);
  await db.query(`insert into public.integrations (business_id, provider, connection_status, last_error) values ($1, 'gmail', 'error', 'Rate limited')`, [bidC]);
});
const an = (await as(C, () => db.query(`select public.analytics_summary($1, 30) as s`, [bidC]))).rows[0].s;
const biz = an.business;
check(
  "analytics: business counts skip archived records",
  biz.contacts === 3 && biz.leads === 2 && biz.customers === 1 && biz.active_projects === 1,
  JSON.stringify(biz),
);
check("analytics: outstanding and overdue tasks", biz.outstanding_tasks === 3 && biz.overdue_tasks === 1 && biz.open_with_due === 2);
check(
  "analytics: tasks in the period (older ones excluded), with on-time completions",
  an.tasks.created === 5 && an.tasks.completed === 2 && an.tasks.completed_with_due === 2 && an.tasks.completed_on_time === 1,
  JSON.stringify({ ...an.tasks, daily: undefined }),
);
check(
  "analytics: one row per day, ending today",
  an.tasks.daily.length === 30 && an.tasks.daily.at(-1).created === 5 && an.tasks.daily.at(-1).day === an.end,
);
const ai = an.ai;
check("analytics: replies and failed replies", ai.conversations === 1 && ai.replies === 3 && ai.failed_replies === 1, JSON.stringify({ ...ai, daily: undefined, tools: undefined }));
check("analytics: tool calls and success", ai.tool_calls === 3 && ai.tool_ok === 2 && ai.tool_failed === 1);
check("analytics: response time excludes failed replies", ai.latency_p50_ms === 3000 && ai.latency_p90_ms === 3800 && ai.timed_replies === 2);
const sc = ai.tools.find((t) => t.name === "search_contacts");
check("analytics: per-tool breakdown", ai.tools[0].name === "search_contacts" && sc.calls === 2 && sc.p50_ms === 200 && ai.tools.find((t) => t.name === "create_task").failed === 1);
check("analytics: token totals per provider", ai.usage.length === 1 && ai.usage[0].input_tokens === 150 && ai.usage[0].output_tokens === 30 && ai.usage[0].replies === 3);
check("analytics: no message text or tool input in the result", !/secret question|private/.test(JSON.stringify(an)));
check("analytics: approvals by status, drafts apart", an.approvals.by_status.pending_approval === 1 && an.approvals.by_status.rejected === 1 && an.approvals.drafts === 1);
check(
  "analytics: integration errors and connection states",
  an.integrations.errors["gmail.error"] === 1 && an.integrations.connections[0].status === "error" && !an.integrations.errors["task.created"],
);
const anB = (await as(B, () => db.query(`select public.analytics_summary($1, 30) as s`, [bidC]))).rows[0].s;
check("analytics: another owner gets nothing", anB === null);
await expectError("analytics: the period must be 1–366 days", () => as(C, () => db.query(`select public.analytics_summary($1, 0)`, [bidC])));
const an7 = (await as(C, () => db.query(`select public.analytics_summary($1, 7) as s`, [bidC]))).rows[0].s;
check("analytics: a 7-day period has 7 days", an7.tasks.daily.length === 7 && an7.days === 7);

/* ---------------- Phase 6: team members ---------------- */
{
  const D = "44444444-4444-4444-4444-444444444444"; // admin in A's business
  const E = "55555555-5555-5555-5555-555555555555"; // member in A's business
  await db.exec(`insert into auth.users (id, email) values ('${D}', 'd@example.test'), ('${E}', 'e@example.test');`);
  const role = async (u) => (await as(u, () => db.query(`select public.business_role($1) r`, [bidA]))).rows[0].r;

  await as(A, () => db.query(`insert into public.business_members (business_id, user_id, role, invited_by) values ($1, $2, 'admin', $3), ($1, $4, 'member', $3)`, [bidA, D, A, E]));
  check("team: the owner adds an admin and a member", (await role(A)) === "owner" && (await role(D)) === "admin" && (await role(E)) === "member" && (await role(B)) === null);
  await expectError("team: the owner can't also be a member", () => as(A, () => db.query(`insert into public.business_members (business_id, user_id) values ($1, $2)`, [bidA, A])));
  await expectError("team: a member can't add people", () => as(E, () => db.query(`insert into public.business_members (business_id, user_id) values ($1, $2)`, [bidA, B])));
  const selfPromote = await as(E, () => db.query(`update public.business_members set role = 'admin' where user_id = $1`, [E]));
  check("team: a member can't make themselves an admin", selfPromote.affectedRows === 0 && (await role(E)) === "member");
  await expectError("team: nobody joins someone else's business", () => as(B, () => db.query(`insert into public.business_members (business_id, user_id) values ($1, $2)`, [bidA, B])));

  // the business's records are shared
  await as(A, () => db.query(`insert into public.contacts (business_id, first_name) values ($1, 'Team Contact')`, [bidA]));
  const aContacts = await as(A, () => db.query(`select id from public.contacts where business_id = $1 order by id`, [bidA]));
  const eContacts = await as(E, () => db.query(`select id from public.contacts where business_id = $1 order by id`, [bidA]));
  check("team: a member sees the business's contacts, the same as the owner", eContacts.rows.length > 0 && JSON.stringify(eContacts.rows) === JSON.stringify(aContacts.rows));
  await as(E, () => db.query(`insert into public.tasks (business_id, title) values ($1, 'Member task')`, [bidA]));
  const aSeesTask = await as(A, () => db.query(`select 1 from public.tasks where title = 'Member task'`));
  check("team: a member adds a task the owner sees", aSeesTask.rows.length === 1);
  const eBiz = await as(E, () => db.query(`select name from public.businesses`));
  check("team: a member sees the business (and only that one)", eBiz.rows.length === 1 && eBiz.rows[0].name === "Acme");
  const eRename = await as(E, () => db.query(`update public.businesses set name = 'Hacked' where id = $1`, [bidA]));
  check("team: a member can't change the business's settings", eRename.affectedRows === 0);
  const dRename = await as(D, () => db.query(`update public.businesses set description = 'Set by the admin' where id = $1`, [bidA]));
  check("team: an admin can", dRename.affectedRows === 1);
  await expectError("team: an admin can't take over the business", () => as(D, () => db.query(`update public.businesses set owner_id = $2 where id = $1`, [bidA, D])));
  const dDelete = await as(D, () => db.query(`delete from public.businesses where id = $1`, [bidA]));
  check("team: an admin can't delete the business", dDelete.affectedRows === 0);

  // integrations (Gmail, outreach keys) are for the owner and admins
  await as(A, () => db.query(`insert into public.integrations (business_id, provider, connection_status) values ($1, 'team-test', 'connected') on conflict do nothing`, [bidA]));
  const eInt = await as(E, () => db.query(`select 1 from public.integrations where business_id = $1`, [bidA]));
  const dInt = await as(D, () => db.query(`select 1 from public.integrations where business_id = $1 and provider = 'team-test'`, [bidA]));
  check("team: a member can't see integrations; an admin can", eInt.rows.length === 0 && dInt.rows.length === 1);

  // AI conversations are private to whoever started them
  const aConv = (await as(A, () => db.query(`insert into public.conversations (business_id, title) values ($1, 'Owner chat') returning id, created_by`, [bidA]))).rows[0];
  const eConv = (await as(E, () => db.query(`insert into public.conversations (business_id, title) values ($1, 'Member chat') returning id, created_by`, [bidA]))).rows[0];
  check("team: a conversation records who started it", aConv.created_by === A && eConv.created_by === E);
  await as(E, () => db.query(`insert into public.messages (business_id, conversation_id, role, content) values ($1, $2, 'user', 'member question')`, [bidA, eConv.id]));
  const eSees = await as(E, () => db.query(`select title from public.conversations where business_id = $1`, [bidA]));
  const aSees = await as(A, () => db.query(`select title from public.conversations where id = $1`, [eConv.id]));
  const aMsgs = await as(A, () => db.query(`select 1 from public.messages where conversation_id = $1`, [eConv.id]));
  check("team: each person sees only their own AI conversations", eSees.rows.map((r) => r.title).join() === "Member chat" && aSees.rows.length === 0 && aMsgs.rows.length === 0);
  await expectError("team: nobody writes into someone else's conversation", () =>
    as(E, () => db.query(`insert into public.messages (business_id, conversation_id, role, content) values ($1, $2, 'user', 'x')`, [bidA, aConv.id])));
  await as(E, () => db.query(`insert into public.ai_actions (business_id, conversation_id, tool_name, permission_level, description) values ($1, $2, 'create_task', 'execute', 'Member proposal')`, [bidA, eConv.id]));
  const aActs = await as(A, () => db.query(`select 1 from public.ai_actions where description = 'Member proposal'`));
  const eActs = await as(E, () => db.query(`select 1 from public.ai_actions where description = 'Member proposal'`));
  check("team: AI actions follow their conversation", eActs.rows.length === 1 && aActs.rows.length === 0);
  const old = (await db.query(`select count(*)::int n from public.conversations where created_by is null`)).rows[0].n;
  check("team: existing conversations belong to the owner", old === 0);

  // names, activity, documents
  const eSeesA = await as(E, () => db.query(`select 1 from public.profiles where id = $1`, [A]));
  const bSeesA = await as(B, () => db.query(`select 1 from public.profiles where id = $1`, [E]));
  check("team: teammates see each other's names; outsiders don't", eSeesA.rows.length === 1 && bSeesA.rows.length === 0);
  await as(E, () => db.query(`insert into public.activity_logs (business_id, actor_type, actor_id, action) values ($1, 'user', $2, 'task.created')`, [bidA, E]));
  const aLog = await as(A, () => db.query(`select 1 from public.activity_logs where actor_id = $1`, [E]));
  check("team: the activity log shows what members did", aLog.rows.length === 1);
  await as(E, () => db.query(`insert into storage.objects (bucket_id, name) values ('documents', $1)`, [`${bidA}/team.pdf`]));
  await expectError("team: an outsider can't add documents to the business", () =>
    as(B, () => db.query(`insert into storage.objects (bucket_id, name) values ('documents', $1)`, [`${bidA}/x.pdf`])));
  const odd = await as(E, () => db.query(`select 1 from storage.objects where name = 'not-a-business/x.pdf'`));
  check("team: a folder that isn't a business is refused, not an error", odd.rows.length === 0);

  // analytics: owner and admins
  const anD = (await as(D, () => db.query(`select public.analytics_summary($1, 30) as s`, [bidA]))).rows[0].s;
  const anE = (await as(E, () => db.query(`select public.analytics_summary($1, 30) as s`, [bidA]))).rows[0].s;
  check("team: analytics for the owner and admins, not members", anD !== null && anE === null);

  // outsiders still see nothing
  const bTeam = await as(B, () => db.query(`select 1 from public.business_members where business_id = $1`, [bidA]));
  const bContacts = await as(B, () => db.query(`select 1 from public.contacts where business_id = $1`, [bidA]));
  check("team: an outsider sees neither the team nor the records", bTeam.rows.length === 0 && bContacts.rows.length === 0);

  // an admin changes a role and removes a member; the member loses access at once
  await as(D, () => db.query(`update public.business_members set role = 'admin' where business_id = $1 and user_id = $2`, [bidA, E]));
  check("team: an admin changes someone's role", (await role(E)) === "admin");
  await as(D, () => db.query(`delete from public.business_members where business_id = $1 and user_id = $2`, [bidA, E]));
  const gone = await as(E, () => db.query(`select 1 from public.contacts where business_id = $1`, [bidA]));
  check("team: a removed member loses access straight away", (await role(E)) === null && gone.rows.length === 0);
}

/* ---------------- Phase 7: growth (sales, site hits, social) ---------------- */
{
  const D = "44444444-4444-4444-4444-444444444444"; // still an admin in A's business
  const F = "66666666-6666-6666-6666-666666666666"; // a member
  await db.exec(`insert into auth.users (id, email) values ('${F}', 'f@example.test');`);
  await as(A, () => db.query(`insert into public.business_members (business_id, user_id, role, invited_by) values ($1, $2, 'member', $3)`, [bidA, F, A]));

  const c = (await as(A, () => db.query(`insert into public.contacts (business_id, first_name, lead_source) values ($1, 'Buyer', 'ringly.ie website') returning id`, [bidA]))).rows[0].id;
  const sale = (await as(D, () => db.query(
    `insert into public.sales (business_id, contact_id, service, setup_amount, monthly_amount, lead_source) values ($1, $2, 'ai_receptionist', 99, 99, 'ringly.ie website') returning id`,
    [bidA, c],
  ))).rows[0].id;
  check("growth: an admin records a sale", Boolean(sale));
  const fSales = await as(F, () => db.query(`select 1 from public.sales where business_id = $1`, [bidA]));
  const bSales = await as(B, () => db.query(`select 1 from public.sales where business_id = $1`, [bidA]));
  check("growth: members and outsiders don't see sales", fSales.rows.length === 0 && bSales.rows.length === 0);
  await expectError("growth: a member can't record a sale", () => as(F, () => db.query(`insert into public.sales (business_id, setup_amount) values ($1, 5)`, [bidA])));
  await expectError("growth: no negative amounts", () => as(A, () => db.query(`insert into public.sales (business_id, setup_amount) values ($1, -1)`, [bidA])));
  await expectError("growth: a sale can't end before it starts", () => as(A, () => db.query(`insert into public.sales (business_id, started_at, ended_at) values ($1, '2026-12-01', '2026-11-01')`, [bidA])));
  const cB = (await as(B, () => db.query(`insert into public.contacts (business_id, first_name) values ($1, 'Other') returning id`, [bidB]))).rows[0].id;
  await expectError("growth: a sale can't point at another business's contact", () => as(A, () => db.query(`insert into public.sales (business_id, contact_id) values ($1, $2)`, [bidA, cB])));
  await as(A, () => db.query(`delete from public.contacts where id = $1`, [c]));
  const kept = (await as(A, () => db.query(`select contact_id, business_id, lead_source from public.sales where id = $1`, [sale]))).rows[0];
  check("growth: deleting the contact keeps the sale and its source", kept && kept.contact_id === null && kept.business_id === bidA && kept.lead_source === "ringly.ie website");

  await as(A, () => db.query(`insert into public.site_hits (business_id, path, referrer, utm_source, device, country, entry) values ($1, '/', 'l.instagram.com', 'instagram', 'mobile', 'IE', true)`, [bidA]));
  await expectError("growth: a hit's country is a two-letter code", () => as(A, () => db.query(`insert into public.site_hits (business_id, path, country) values ($1, '/', 'Ireland')`, [bidA])));
  const fHits = await as(F, () => db.query(`select 1 from public.site_hits`));
  const dHits = await as(D, () => db.query(`select 1 from public.site_hits where business_id = $1`, [bidA]));
  check("growth: site hits for the owner and admins only", fHits.rows.length === 0 && dHits.rows.length === 1);

  await as(A, () => db.query(`insert into public.social_snapshots (business_id, platform, day, followers, source) values ($1, 'instagram', '2026-12-06', 32, 'windsor')`, [bidA]));
  await expectError("growth: one snapshot per platform per day", () => as(A, () => db.query(`insert into public.social_snapshots (business_id, platform, day, followers) values ($1, 'instagram', '2026-12-06', 33)`, [bidA])));
  await expectError("growth: only known platforms", () => as(A, () => db.query(`insert into public.social_snapshots (business_id, platform, day) values ($1, 'myspace', '2026-12-06')`, [bidA])));
  await as(A, () => db.query(`insert into public.social_posts (business_id, platform, external_id, content_type, views) values ($1, 'instagram', 'p1', 'pov', 51)`, [bidA]));
  await expectError("growth: one row per post per platform", () => as(A, () => db.query(`insert into public.social_posts (business_id, platform, external_id) values ($1, 'instagram', 'p1')`, [bidA])));
  const fPosts = await as(F, () => db.query(`select 1 from public.social_posts`));
  const bPosts = await as(B, () => db.query(`select 1 from public.social_posts`));
  check("growth: social numbers for the owner and admins only", fPosts.rows.length === 0 && bPosts.rows.length === 0);
}

/* ---------------- Phase 9: team tasks (employees, who a task is for) ---------------- */
{
  const D = "44444444-4444-4444-4444-444444444444"; // admin in A's business
  const F = "66666666-6666-6666-6666-666666666666"; // member in A's business

  const joey = (await as(D, () => db.query(
    `insert into public.employees (business_id, name, email, handles) values ($1, 'Joey', 'joey.sharkey@ringly.ie', 'Calls to dental practices') returning id`,
    [bidA],
  ))).rows[0].id;
  check("team tasks: an admin adds an employee", Boolean(joey));
  await expectError("team tasks: one employee per email (any case)", () =>
    as(A, () => db.query(`insert into public.employees (business_id, name, email) values ($1, 'Joey again', 'Joey.Sharkey@ringly.ie')`, [bidA])));
  await expectError("team tasks: a member can't add employees", () =>
    as(F, () => db.query(`insert into public.employees (business_id, name, email) values ($1, 'X', 'x@ringly.ie')`, [bidA])));
  await expectError("team tasks: an email must look like one", () =>
    as(A, () => db.query(`insert into public.employees (business_id, name, email) values ($1, 'Bad', 'not-an-email')`, [bidA])));
  const fSees = await as(F, () => db.query(`select name from public.employees where business_id = $1`, [bidA]));
  const bSees = await as(B, () => db.query(`select 1 from public.employees where business_id = $1`, [bidA]));
  check("team tasks: members see the employees; outsiders don't", fSees.rows.length === 1 && bSees.rows.length === 0);
  const fEdit = await as(F, () => db.query(`update public.employees set name = 'Hacked' where id = $1`, [joey]));
  check("team tasks: a member can't rename an employee", fEdit.affectedRows === 0);

  const t = (await as(A, () => db.query(
    `insert into public.tasks (business_id, title, assignee_id, assigned_by, assign_reason, source_key) values ($1, 'Call Meares Dental', $2, 'ai', 'Joey does dental calls', 'reply-1-abc:2026-12-08') returning id`,
    [bidA, joey],
  ))).rows[0].id;
  const viaView = (await as(F, () => db.query(`select assignee_id, assigned_by, source_key, is_overdue from public.task_overview where id = $1`, [t]))).rows[0];
  check("team tasks: task_overview shows who a task is for", viaView && viaView.assignee_id === joey && viaView.assigned_by === "ai" && viaView.is_overdue === false);
  await expectError("team tasks: one task per waiting thing", () =>
    as(A, () => db.query(`insert into public.tasks (business_id, title, source_key) values ($1, 'Again', 'reply-1-abc:2026-12-08')`, [bidA])));
  await expectError("team tasks: assigned_by is ai or user", () =>
    as(A, () => db.query(`insert into public.tasks (business_id, title, assigned_by) values ($1, 'x', 'robot')`, [bidA])));
  const empB = (await as(B, () => db.query(`insert into public.employees (business_id, name, email) values ($1, 'Other', 'o@beta.test') returning id`, [bidB]))).rows[0].id;
  await expectError("team tasks: a task can't go to another business's employee", () =>
    as(A, () => db.query(`insert into public.tasks (business_id, title, assignee_id) values ($1, 'x', $2)`, [bidA, empB])));
  await as(A, () => db.query(`delete from public.employees where id = $1`, [joey]));
  const kept = (await as(A, () => db.query(`select assignee_id, business_id from public.tasks where id = $1`, [t]))).rows[0];
  check("team tasks: removing an employee keeps their tasks, unassigned", kept && kept.assignee_id === null && kept.business_id === bidA);
}

console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
