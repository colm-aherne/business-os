/* Inbox leads from the ringly.ie Zoho mailboxes, against a fake Zoho (global fetch is replaced; nothing reaches Zoho).
 * Run: npm run test:zoho
 *
 * Checks: Zoho's message list parses (HTML entities, display names, timestamps, unread); machine and own senders are
 * left out; the Mail API is only ever read (GET), with POSTs only to the accounts server for tokens; an expired access
 * token is refreshed once; the callback only trusts Zoho's accounts servers; the free plan's extra "Inbox"-type
 * folders aren't mistaken for the Inbox. */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const jiti = createJiti(import.meta.url, {
  alias: { "server-only": path.join(root, "node_modules", "server-only", "empty.js"), "@": path.join(root, "src") },
});
const zoho = await jiti.import(path.join(root, "src/lib/integrations/zoho.ts"));
const { isLeadSender, INBOX_LEAD_KEY, inboxLeadKey } = await jiti.import(path.join(root, "src/lib/inbox-leads.ts"));
const { readDismissed, withDismissed } = await jiti.import(path.join(root, "src/lib/website-leads.ts"));

let fails = 0;
const ok = (c, m) => {
  if (c) console.log("ok  ", m);
  else {
    fails++;
    console.log("FAIL", m);
  }
};
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/* ---- parsing (shapes copied from a real Zoho EU free-plan mailbox) ---- */
{
  const m = zoho.toMessage({
    summary: "Hi Colm,      There&#39;s been a new sign-in &amp; more",
    sentDateInGMT: "1795691365000",
    subject: "Missed calls &amp; bookings",
    messageId: "1795694968019005600",
    toAddress: "&lt;info@ringly.ie&gt;",
    folderId: "705876000000002008",
    sender: "Mary Byrne",
    receivedTime: "1795694967995",
    fromAddress: "Mary@WellDoc.ie",
    status: "0",
  });
  ok(m.fromEmail === "mary@welldoc.ie" && m.fromName === "Mary Byrne", "sender address lower-cased, display name kept");
  ok(m.subject === "Missed calls & bookings" && m.summary === "Hi Colm, There's been a new sign-in & more", "entities decoded, spaces squashed");
  ok(m.receivedAt === new Date(1795694967995).toISOString() && m.unread === true, "receivedTime → ISO, status 0 = unread");
  ok(m.to === "<info@ringly.ie>", "to address decoded");
  const same = zoho.toMessage({ messageId: "1", folderId: "2", sender: "noreply@zohoaccounts.eu", fromAddress: "noreply@zohoaccounts.eu", status: "1", receivedTime: "1" });
  ok(same.fromName === null && same.unread === false, "a sender that's just the address has no display name");
  ok(zoho.addressOf('"Aoife" <Aoife@X.ie>') === "aoife@x.ie" && zoho.addressOf("&lt;a@b.ie&gt;") === "a@b.ie" && zoho.addressOf("nobody") === null, "addressOf");
  ok(zoho.htmlToText("<p>Hello&nbsp;there</p><style>x{}</style><div>Line<br>two</div>") === "Hello there\nLine\ntwo", "HTML body to text");
}

/* ---- which senders are leads ---- */
{
  const own = new Set(["colm.aherne.ringly@gmail.com"]);
  const yes = ["mary@welldoc.ie", "anne@annehegarty.ie", "info@kerryskin.ie", "someone@gmail.com"];
  const no = [
    "noreply@zohoaccounts.eu",
    "sujith.t@eu.zohocorp.com",
    "notification@zohostore.eu",
    "welcome@zoho.eu",
    "colm.aherne@ringly.ie",
    "info@ringly.ie",
    "colm.aherne.ringly@gmail.com",
    "mailer-daemon@googlemail.com",
    "no-reply@accounts.google.com",
    "newsletter@somebrand.ie",
    null,
    "not-an-address",
  ];
  ok(yes.every((e) => isLeadSender(e, own)), "people are leads (including a business's info@)");
  const wrong = no.filter((e) => isLeadSender(e, own));
  ok(wrong.length === 0, `machines, Zoho and your own addresses aren't${wrong.length ? `: ${wrong.join(", ")}` : ""}`);
  ok(INBOX_LEAD_KEY.test(inboxLeadKey("705876000000002002", "1795694968019005600")) && !INBOX_LEAD_KEY.test("1.2; drop"), "lead keys");
}

/* ---- dismissed lists are kept apart ---- */
{
  let s = withDismissed({ websiteLeads: { dismissed: ["w1"] }, other: 1 }, "1.2", true, "inboxLeads");
  ok(readDismissed(s).join() === "w1" && readDismissed(s, "inboxLeads").join() === "1.2" && s.other === 1, "inbox dismissals don't touch website ones");
  s = withDismissed(s, "1.2", false, "inboxLeads");
  ok(readDismissed(s, "inboxLeads").length === 0, "undo");
}

/* ---- accounts servers and folders ---- */
ok(zoho.zohoAccountsServer("https://accounts.zoho.eu") === "https://accounts.zoho.eu", "EU accounts server trusted");
ok(zoho.zohoAccountsServer("https://accounts.zoho.com/") === "https://accounts.zoho.com", "US accounts server trusted");
ok(!zoho.zohoAccountsServer("https://accounts.zoho.eu.evil.com") && !zoho.zohoAccountsServer("http://accounts.zoho.eu"), "lookalikes refused");
ok(zoho.zohoMailHost("https://accounts.zoho.eu") === "https://mail.zoho.eu", "mail host from accounts server");
{
  const folders = [
    { folderId: "9", folderName: "Notification", folderType: "Inbox" },
    { folderId: "8", folderName: "Inbox", folderType: "Inbox" },
    { folderId: "7", folderName: "Newsletter", folderType: "Inbox" },
  ];
  ok(zoho.pickInbox(folders)?.folderId === "8", "the real Inbox, not Notification/Newsletter");
}

/* ---- the fake Zoho ---- */
process.env.ZOHO_CLIENT_ID = "1000.TEST";
process.env.ZOHO_CLIENT_SECRET = "secret";
const calls = [];
let tokenValid = "t2";
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const method = (init.method ?? "GET").toUpperCase();
  calls.push({ host: u.host, path: u.pathname, method });
  if (u.host === "accounts.zoho.eu" && u.pathname === "/oauth/v2/token") {
    const p = new URLSearchParams(String(init.body));
    if (p.get("refresh_token") === "dead") return json(200, { error: "invalid_code" });
    return json(200, { access_token: "t2", expires_in: 3600 });
  }
  if (u.host === "mail.zoho.eu") {
    const auth = new Headers(init.headers).get("authorization");
    if (auth !== `Zoho-oauthtoken ${tokenValid}`) return json(401, { data: { errorCode: "INVALID_OAUTHTOKEN" }, status: { code: 401 } });
    if (u.pathname === "/api/accounts/1/messages/view") {
      ok(u.searchParams.get("folderId") === "8", "lists only the Inbox folder");
      return json(200, { data: [{ messageId: "11", folderId: "8", fromAddress: "a@b.ie", sender: "A B", receivedTime: "1795694967995", status: "1" }] });
    }
    if (u.pathname === "/api/accounts/1/folders/8/messages/11/content") return json(200, { data: { messageId: "11", content: "<p>Hi there</p>" } });
    return json(404, { data: { errorCode: "NOT_FOUND" } });
  }
  throw new Error(`unexpected request ${url}`);
};

try {
  // An access token that's died is refreshed once, then the call goes through.
  let current = "stale";
  let invalidated = 0;
  const client = zoho.zohoMail({
    mailHost: "https://mail.zoho.eu",
    token: async () => current,
    invalidate: () => {
      invalidated++;
      current = "t2";
    },
  });
  const list = await client.inbox("1", "8");
  ok(list.length === 1 && list[0].fromEmail === "a@b.ie" && invalidated === 1, "a 401 refreshes the token once and retries");
  ok((await client.content("1", "8", "11")) === "Hi there", "message body as text");

  // A token that stays bad is an expired connection, not a loop.
  tokenValid = "never";
  let err = null;
  try {
    await client.inbox("1", "8");
  } catch (e) {
    err = e;
  }
  ok(err?.kind === "expired", "a token that stays bad means reconnect");
  tokenValid = "t2";

  // Refresh tokens.
  ok((await zoho.refreshZohoToken("https://accounts.zoho.eu", "good")).access_token === "t2", "refresh token swapped for an access token");
  err = null;
  try {
    await zoho.refreshZohoToken("https://accounts.zoho.eu", "dead");
  } catch (e) {
    err = e;
  }
  ok(err?.kind === "expired", "a revoked refresh token is 'expired'");

  // Read-only: the Mail API only ever sees GETs.
  const mailWrites = calls.filter((c) => c.host.startsWith("mail.") && c.method !== "GET");
  ok(mailWrites.length === 0, "the Mail API is only read (GET)");
  ok(calls.filter((c) => c.method === "POST").every((c) => c.host.startsWith("accounts.")), "POSTs only go to the accounts server");

  const url = new URL(zoho.zohoAuthUrl("http://localhost:3000/api/integrations/zoho/callback", "n"));
  ok(url.searchParams.get("scope").split(",").every((s) => s.endsWith(".READ")), "only READ scopes are asked for");
  ok(url.searchParams.get("access_type") === "offline" && url.searchParams.get("prompt") === "consent", "asks for a lasting key");
} finally {
  globalThis.fetch = realFetch;
}

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
