/* The Growth page's sums: website visits, content-type comparison, followers, sales and the cold-email funnel.
 * Run: npm run test:growth  (the tables and RLS are tested in supabase/tests/schema.test.mjs) */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const jiti = createJiti(import.meta.url, {
  alias: { "server-only": path.join(root, "node_modules", "server-only", "empty.js"), "@": path.join(root, "src") },
});
const g = await jiti.import(path.join(root, "src/lib/growth.ts"));
const s = await jiti.import(path.join(root, "src/lib/sales.ts"));
const f = await jiti.import(path.join(root, "src/lib/ringly/funnel.ts"));
const srv = await jiti.import(path.join(root, "src/lib/growth-server.ts"));

let fails = 0;
const ok = (c, m) => {
  if (c) console.log("ok  ", m);
  else {
    fails++;
    console.log("FAIL", m);
  }
};

/* ---------- website ---------- */
{
  ok(g.sourceOf({ utm_source: "ig", referrer: "google.com" }) === "Instagram", "a utm_source beats the referrer");
  ok(g.sourceOf({ utm_source: "", referrer: "l.instagram.com" }) === "Instagram", "Instagram's link wrapper counts as Instagram");
  ok(g.sourceOf({ utm_source: "", referrer: "www.google.ie" }) === "Google", "any Google domain is Google");
  ok(g.sourceOf({ utm_source: "", referrer: "" }) === "Direct", "no referrer is Direct");
  ok(g.sourceOf({ utm_source: "", referrer: "www.someblog.ie" }) === "someblog.ie", "an unknown site is shown by name");

  const days = g.lastDays(3, "Europe/Dublin", new Date("2026-12-06T10:00:00Z"));
  ok(JSON.stringify(days) === JSON.stringify(["2026-12-04", "2026-12-05", "2026-12-06"]), "lastDays ends today, oldest first");
  ok(g.dayIn("2026-07-01T23:30:00Z", "Europe/Dublin") === "2026-07-02", "a late-evening UTC hit in summer is the next Irish day");

  const hit = (o) => ({ occurred_at: "2026-12-05T12:00:00Z", path: "/", referrer: "", utm_source: "", utm_medium: "", utm_campaign: "", utm_content: "", device: "mobile", country: "IE", entry: false, ...o });
  const w = g.summariseHits(
    [
      hit({ entry: true, utm_source: "instagram", utm_campaign: "dental" }),
      hit({ path: "/dental" }),
      hit({ entry: true, referrer: "google.com", device: "desktop", occurred_at: "2026-12-06T09:00:00Z" }),
      hit({ occurred_at: "2026-11-01T09:00:00Z", entry: true }),
    ].slice(0, 3),
    days,
    "Europe/Dublin",
  );
  ok(w.views === 3 && w.visits === 2, "views count every page, visits only arrivals");
  ok(w.daily.find((d) => d.day === "2026-12-05").views === 2 && w.daily.find((d) => d.day === "2026-12-06").visits === 1, "hits land on their own day");
  ok(w.sources.map((x) => x.key).sort().join() === "Google,Instagram", "sources come from arrivals only");
  ok(w.campaigns[0]?.key === "dental", "tagged campaigns are listed");
  ok(w.pages[0].key === "/" && w.pages[0].views === 2, "pages count views");
  ok(w.devices.some((d) => d.key === "Mobile"), "devices are capitalised");
}

/* ---------- content experiments ---------- */
{
  const post = (o) => ({ id: Math.random().toString(36), platform: "instagram", external_id: "x", url: null, posted_at: null, media_type: "VIDEO", caption: "", content_type: null, content_type_set: false, views: null, reach: null, likes: null, comments: null, shares: null, saves: null, follows: null, avg_watch_ms: null, source: "windsor", metrics_at: null, ...o });
  const posts = [
    post({ content_type: "chat video", views: 1000, reach: 800, likes: 40, comments: 4, shares: 6, saves: 10 }),
    post({ content_type: "chat video", views: 500, reach: 200, likes: 10 }),
    post({ content_type: "tip image", views: 300, reach: 100, likes: 5 }),
    post({ content_type: null, views: null, reach: null }),
  ];
  const t = g.compareContentTypes(posts);
  const chat = t.find((x) => x.type === "chat video");
  ok(t[0].type === "chat video", "types are sorted by average views");
  ok(chat.posts === 2 && chat.views === 750 && chat.reach === 500, "averages per type");
  ok(Math.abs(chat.rate - 70 / 1000) < 1e-9, "rate = interactions ÷ reach over posts with reach");
  ok(chat.best.views === 1000, "the best post is the most viewed");
  const un = t.find((x) => x.type === "unlabelled");
  ok(un && un.views === null && un.rate === null, "an unlabelled post with no numbers shows no average, not zero");
  ok(/at least two/.test(g.sampleNote([{ type: "chat video", posts: 9 }])), "one type can't be compared");
  ok(/Too few/.test(g.sampleNote(t)), "under 5 posts a type: no winner yet");
  ok(/Enough/.test(g.sampleNote([{ type: "a", posts: 12 }, { type: "b", posts: 10 }])), "10+ each is a fair comparison");
  ok(g.guessContentType("CAROUSEL_ALBUM", "") === "carousel" && g.guessContentType("IMAGE", "") === "photo post", "the platform's media type gives a first guess");
  ok(g.guessContentType("VIDEO", "Hello") === null, "videos are left for a person to label");
  ok(g.guessContentType("VIDEO", "Thanks @kerrydental for the collab") === "partnership", "partnership captions are spotted");

  const snap = (platform, day, followers) => ({ platform, day, followers, reach: null, views: null, engagement: null, profile_visits: null, website_clicks: null, source: "manual" });
  const fs = g.followerSummary([snap("instagram", "2026-10-01", 100), snap("instagram", "2026-11-06", 120), snap("instagram", "2026-12-05", 150), snap("tiktok", "2026-12-01", 40)], "2026-11-07");
  ok(fs.get("instagram").latest.followers === 150 && fs.get("instagram").change === 30, "follower change from the last figure before the period");
  ok(fs.get("tiktok").change === null, "a single figure has no change yet");
  ok(!fs.has("facebook"), "a platform with no figures is left out");
}

/* ---------- sales ---------- */
{
  ok(s.monthsBilled("2026-01-31", null, "2026-03-30") === 2, "Jan 31 start bills Jan 31 and Feb 28, not yet Mar 31");
  ok(s.monthsBilled("2026-01-31", null, "2026-03-31") === 3, "...and Mar 31 on the day");
  ok(s.monthsBilled("2026-12-07", null, "2026-12-06") === 0, "a sale starting tomorrow has billed nothing");
  ok(s.monthsBilled("2026-09-15", "2026-11-15", "2026-12-06") === 2, "cancelling on a charge day stops that charge");
  const sale = (o) => ({ id: Math.random().toString(36), contact_id: "c1", contact_name: null, service: "ai_receptionist", description: "", setup_amount: 99, monthly_amount: 99, currency: "EUR", started_at: "2026-11-01", ended_at: null, lead_source: null, notes: null, created_at: "", ...o });
  const tot = s.salesTotals(
    [sale({}), sale({ contact_id: "c2", service: "ads_management", setup_amount: 299, monthly_amount: 199, started_at: "2026-12-01", ended_at: "2026-12-05" }), sale({ contact_id: "c3", started_at: "2027-01-01" })],
    "2026-12-06",
  );
  ok(tot.count === 2 && tot.customers === 2, "future sales aren't counted yet");
  ok(tot.active === 1 && tot.mrr === 99, "MRR only from active sales");
  ok(tot.setupTotal === 398 && tot.revenueToDate === 398 + 99 * 2 + 199, "revenue = setup fees + months billed");
  ok(s.channelOf("Email to info@ringly.ie") === "Inbound email" && s.channelOf("ringly.ie website") === "Website" && s.channelOf(null) === "Unknown", "lead sources group into channels");
  ok(s.channelOf("Cold outreach (dental)") === "Cold outreach" && s.channelOf("Instagram DM") === "Social", "outreach and social channels");
}

/* ---------- cold-email funnel ---------- */
{
  ok(f.weekOf("2026-12-06") === "2026-11-30" && f.weekOf("2026-11-30") === "2026-11-30", "weeks start on Monday");
  const row = (o) => ({ threadId: "t", account: "a@ringly.ie", email: "x@y.ie", business: "", contact: "", niche: "dental", location: "", subject: "", sent: "2026-12-01 09:00", script: "t9", status: "Sent", manual: "", followUp: "", notes: "", ...o });
  const out = f.summariseOutreach(
    [
      {
        account: "a@ringly.ie",
        rows: [
          row({ threadId: "1", status: "Interested", email: "Anne@Clinic.ie" }),
          row({ threadId: "2", status: "Bounced" }),
          row({ threadId: "3", status: "Not interested", niche: "physio" }),
          row({ threadId: "4", sent: "2026-10-01 09:00" }),
          row({ threadId: "5", sent: "" }),
        ],
      },
      { account: "b@ringly.ie", rows: [row({ threadId: "1", status: "Interested" })] },
    ],
    "2026-11-07",
  );
  ok(out.sent === 3, "only emails sent in the period, each thread once across accounts");
  ok(out.replied === 2 && out.interested === 1 && out.bounced === 1, "replies, interested and bounces");
  ok(out.interestedEmails.join() === "anne@clinic.ie", "emails are lower-cased for matching the CRM");
  ok(out.byNiche[0].key === "dental" && out.byNiche[0].sent === 2, "grouped by vertical");
  ok(out.byWeek.length === 1 && out.byWeek[0].key === "2026-11-30", "grouped by the week sent");
}

/* ---------- ingest guard ---------- */
{
  ok(!srv.secretMatches("short", "short"), "a short secret is never accepted");
  ok(!srv.secretMatches("x".repeat(32), undefined), "no secret set means nothing gets in");
  ok(srv.secretMatches("k".repeat(32), "k".repeat(32)) && !srv.secretMatches("k".repeat(31) + "j", "k".repeat(32)), "the secret must match exactly");
  const h = srv.hitSchema.parse({ path: "dental", referrer: "WWW.Google.IE", device: "phone", country: "ie", entry: "yes" });
  ok(h.path === "/dental" && h.referrer === "google.ie", "paths get a slash; referrers are trimmed to the host form");
  ok(h.device === "" && h.country === "IE" && h.entry === false, "junk device and entry values fall back instead of failing");
}

console.log(fails ? `\n${fails} FAILED` : "\nALL CHECKS PASSED");
process.exit(fails ? 1 : 0);
