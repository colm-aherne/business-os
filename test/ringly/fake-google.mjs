/* A stand-in for Google's Gmail, Sheets and Drive APIs, for tests and the local preview of the Netlify dashboard. It
 * replaces fetch for Google's addresses only, records every write in state.writes, and throws if anything tries to send
 * an email. Made-up data only. */
export const SENDERS = ["sharkeyjoey7@gmail.com", "joeysharkey47@gmail.com", "sharkeyjoey20@gmail.com", "colm.aherne.ringly@gmail.com", "ringlyoutreach@gmail.com"];
export const MASTER = "1B3aEsPFacPfyiZ650_SPXcUqefUHzZxz-nuSfEBumNk";
export const OPT = "If it's not for you, just say and I won't email again.";
export const OUTREACH_COLS = ["threadId", "email", "business", "contact", "niche", "location", "subject", "sent", "script", "status", "manual", "followUp", "notes",
  "lastReplyDate", "lastReplyFrom", "lastReplySnippet", "lastReplyId", "updated", "replyType", "snoozed"];
const b64 = (s) => Buffer.from(s, "utf8").toString("base64url");
const colNum = (c) => [...c].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1;

export const msg = (o) => ({
  id: o.id, threadId: o.thread, labelIds: o.labels || [], internalDate: String(o.at),
  payload: { mimeType: "text/plain", body: { data: b64(o.body || "") }, headers: [["From", o.from], ["To", o.to || ""], ["Subject", o.subject || ""], ...(o.headers || [])].map(([name, value]) => ({ name, value })) },
});

export const newState = () => ({ writes: [], sheets: { [MASTER]: { "Ringly Settings": [["key", "value", "what it does"]], Senders: [] } }, gmail: Object.fromEntries(SENDERS.map((e) => [e, { threads: {}, drafts: {} }])), off: {}, failFor: {} });

export function addSheet(state, email, tables) {
  const id = "sheet-" + email;
  state.sheets[id] = {};
  const H = { Outreach: OUTREACH_COLS, Leads: ["id", "added", "business", "name", "email", "emailType", "phone", "niche", "location", "hook", "score", "signals", "sourceUrl", "templateId", "script"], Templates: ["id", "name", "subject", "body"], Meta: ["key", "value"] };
  for (const t of Object.keys(H)) state.sheets[id][t] = [H[t], ...(tables[t] || []).map((r) => (Array.isArray(r) ? r : H[t].map((c) => r[c] ?? "")))];
  return id;
}

function parseRange(a1) {
  const m = a1.match(/^'?([^'!]+)'?!([A-Z]+)(\d+)?(?::([A-Z]+)(\d*))?$/);
  if (!m) throw new Error("bad range " + a1);
  return { tab: m[1], c1: colNum(m[2]), r1: m[3] ? Number(m[3]) : 1, c2: m[4] ? colNum(m[4]) : colNum(m[2]), r2: m[4] ? (m[5] ? Number(m[5]) : Infinity) : m[3] ? Number(m[3]) : Infinity };
}
const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
const noTab = () => reply({ error: { message: "Unable to parse range" } }, 400);

export function installFakeGoogle(state) {
  const real = globalThis.fetch;
  const fake = async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    if (!/googleapis\.com$/.test(url.hostname)) return real(input, init);
    const method = init.method || "GET", email = String(init.headers?.authorization || "").replace("Bearer tok-", "");
    const body = init.body ? JSON.parse(init.body) : null;
    const path = decodeURIComponent(url.pathname);
    if (/\/send\b/.test(path)) throw new Error("SOMETHING TRIED TO SEND AN EMAIL: " + path);

    if (url.hostname === "www.googleapis.com") {
      const id = "sheet-" + email;
      return reply({ files: state.sheets[id] ? [{ id, name: "Ringly Outreach Data" }] : [] });
    }
    if (url.hostname === "sheets.googleapis.com") {
      if (state.off.sheets) return reply({ error: { message: "Google Sheets API has not been used in project 123 before or it is disabled." } }, 403);
      const m = path.match(/^\/v4\/spreadsheets\/([^/:]+)(?:(:batchUpdate)|\/values(?::(batchGet|batchUpdate)|\/(.+?)(?::(append|clear))?))?$/);
      if (!m) throw new Error("unknown sheets call " + path);
      const sheet = state.sheets[m[1]];
      if (!sheet) return reply({ error: { message: "Requested entity was not found." } }, 404);
      const read = (a1) => { const r = parseRange(a1), t = sheet[r.tab]; if (!t) return null; return t.slice(r.r1 - 1, r.r2 === Infinity ? undefined : r.r2).map((row) => row.slice(r.c1, r.c2 + 1)); };
      const write = (a1, values) => { const r = parseRange(a1), t = sheet[r.tab]; values.forEach((row, i) => { const y = r.r1 - 1 + i; t[y] = t[y] || []; row.forEach((v, k) => { t[y][r.c1 + k] = v; }); }); state.writes.push({ sheet: m[1], range: a1, values }); };
      if (m[2]) { for (const q of body.requests) if (q.addSheet) sheet[q.addSheet.properties.title] = []; return reply({}); }
      if (!m[3] && !m[4] && method === "GET") return reply({ sheets: Object.keys(sheet).map((title) => ({ properties: { title } })) });
      if (m[3] === "batchGet") { const ranges = url.searchParams.getAll("ranges"); const out = ranges.map(read); if (out.includes(null)) return noTab(); return reply({ valueRanges: out.map((values) => ({ values })) }); }
      if (m[3] === "batchUpdate") { for (const d of body.data) write(d.range, d.values); return reply({}); }
      if (m[5] === "append") { const t = sheet[parseRange(m[4]).tab]; t.push(...body.values); state.writes.push({ sheet: m[1], append: true, values: body.values }); return reply({}); }
      if (m[5] === "clear") { const r = parseRange(m[4]), t = sheet[r.tab]; t.length = Math.min(t.length, r.r1 - 1); state.writes.push({ sheet: m[1], clear: m[4] }); return reply({}); }
      if (method === "GET") { const v = read(m[4]); return v === null ? noTab() : reply({ values: v }); }
      throw new Error("unknown sheets call " + method + " " + path);
    }

    /* Gmail */
    const box = state.gmail[email], rest = path.replace("/gmail/v1/users/me", "");
    if (state.failFor[email]) return reply({ error: { message: state.failFor[email] } }, 401);
    if (rest === "/settings/sendAs") return reply({ sendAs: [{ sendAsEmail: email }] });
    if (rest === "/threads" && method === "GET") {
      const q = url.searchParams.get("q") || "", after = Number((q.match(/after:(\d+)/) || [])[1] || 0) * 1000;
      const text = (m) => Buffer.from(m.payload.body.data, "base64url").toString("utf8"), h = (m, n) => m.payload.headers.find((x) => x.name === n)?.value || "";
      const hit = Object.entries(box.threads).filter(([, list]) => {
        if (/in:drafts/.test(q)) return list.some((m) => m.labelIds.includes("DRAFT") && h(m, "Subject").includes("RINGLY TEMPLATES"));
        const late = list.filter((m) => Number(m.internalDate) > after);
        if (/in:sent/.test(q)) return late.some((m) => m.labelIds.includes("SENT") && /no thanks|won't email again/.test(text(m)));
        if (/from:\(mailer-daemon/.test(q)) return late.some((m) => /mailer-daemon|postmaster/.test(h(m, "From")));
        if (/-from:me/.test(q)) return late.some((m) => !h(m, "From").includes(email));
        return false;
      }).map(([id]) => ({ id }));
      return reply({ threads: hit });
    }
    let m = rest.match(/^\/threads\/([^/]+)\/trash$/);
    if (m) { state.writes.push({ trash: m[1], email }); delete box.threads[m[1]]; for (const k of Object.keys(box.drafts)) if (box.drafts[k].message.threadId === m[1]) delete box.drafts[k]; return reply({}); }
    m = rest.match(/^\/threads\/([^/]+)$/);
    if (m) return box.threads[m[1]] ? reply({ id: m[1], messages: box.threads[m[1]] }) : reply({ error: { message: "Not found" } }, 404);
    if (rest === "/drafts" && method === "GET") return reply({ drafts: Object.keys(box.drafts).map((id) => ({ id })) });
    if (rest === "/drafts" && method === "POST") {
      const id = "d" + Date.now(), t = "t" + id, raw = Buffer.from(body.message.raw, "base64url").toString("utf8");
      const [head, text] = raw.split("\r\n\r\n"), subject = head.match(/Subject: (.*)/)[1], to = head.match(/To: (.*)/)[1];
      const dm = msg({ id: "m" + id, thread: t, labels: ["DRAFT"], at: Date.now(), from: email, to, subject, body: Buffer.from(text, "base64").toString("utf8") });
      box.threads[t] = [dm]; box.drafts[id] = { id, message: dm }; state.writes.push({ draft: subject, email });
      return reply({ id });
    }
    m = rest.match(/^\/drafts\/([^/]+)$/);
    if (m) return box.drafts[m[1]] ? reply(box.drafts[m[1]]) : reply({ error: { message: "Not found" } }, 404);
    throw new Error("unknown gmail call " + method + " " + rest);
  };
  globalThis.fetch = fake;
  return () => { globalThis.fetch = real; };
}

export const fakeDeps = (state) => {
  const mem = new Map();
  return {
    token: async (e) => { if (state.gmail[e]?.notConnected) throw new Error(e + " is not connected yet."); return "tok-" + e; },
    cache: { get: async (k) => mem.get(k) ?? null, set: async (k, v) => { mem.set(k, v); }, del: async (k) => { mem.delete(k); } },
  };
};
