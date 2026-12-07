/*
 * Ringly cold email v7 (7 Dec 2026): the three-step sequence the Zoho senders send (see cold-sender.ts).
 * No secrets, no I/O: safe for the browser, so the Scripts tab can preview them.
 *
 * Why it looks like this (docs/cold-email-playbook-2026-12.md):
 *   - Ringly's own data: the only emails that won interested replies were the short "Missed calls at <clinic>" ones to
 *     clinics (5 replies from 56). v5 and v6 got 0 interested replies from about 1,500 sends.
 *   - Research: first emails under about 80 words do best; one idea, one soft question; no links or prices in the first
 *     email; a short bump, then a polite "closing the loop" email, which often gets the most replies of the three.
 *   - The 30 Nov pivot: receptionists for dental, clinics and trades; Meta and Google ads for everyone else. Never
 *     mention websites, never claim ads results (Ringly has none yet), no prices in cold email.
 * Steps 2 and 3 go out as replies in the same thread, so they have no subject of their own.
 */

export type Offer = "receptionist" | "dental" | "ads";

export type ColdLead = {
  business: string;
  /** First name when one is known, else "". */
  name: string;
  niche: string;
  /** Town, e.g. "Mallow". */
  location: string;
  /** One true opening line about them (the lead finder's), or "". */
  hook: string;
};

export type ColdStep = { step: 1 | 2 | 3; dayAfterFirst: number; subject: string; body: string };

/* Per-niche wording: [one, many, busy (when calls get missed), request, lost (what callers do), example question]. */
type Words = { many: string; busy: string; request: string; lost: string; example: string };
const CLINIC = (many: string, example: string, lost = "book with another clinic"): Words => ({ many, busy: "while you're with a patient", request: "booking request", lost, example });
const TRADE = (many: string, example: string, one: string): Words => ({ many, busy: "while you're on a job", request: "job details", lost: `ring the next ${one} on Google`, example });
const SERVICE = (many: string, example: string, lost = "go elsewhere"): Words => ({ many, busy: "after hours", request: "enquiry", lost, example });

export const WORDS: Record<string, Words> = {
  Dental: CLINIC("dental clinics", "Are you taking new patients?"),
  Audiology: CLINIC("hearing clinics", "How much are hearing aids?"),
  Physio: CLINIC("physio clinics", "Can I get an appointment this week?"),
  Aesthetics: CLINIC("aesthetic clinics", "How much is a consultation?", "book somewhere else"),
  Optician: CLINIC("opticians", "Do I need to book an eye test?", "book somewhere else"),
  Vet: CLINIC("vet clinics", "Can you see my dog today?", "ring another vet"),
  Podiatry: CLINIC("podiatry clinics", "Can I get an appointment this week?"),
  Electrician: TRADE("electricians", "Can you come out today?", "electrician"),
  Plumber: TRADE("plumbers", "Can you come out today?", "plumber"),
  Roofer: TRADE("roofers", "Can you look at a leak this week?", "roofer"),
  Painter: TRADE("painters", "Can you quote for painting a house?", "painter"),
  Carpenter: TRADE("carpenters", "Can you quote for fitted wardrobes?", "carpenter"),
  Builder: TRADE("builders", "Do you do extensions?", "builder"),
  Drainage: TRADE("drainage companies", "Can you clear a blocked drain today?", "drainage company"),
  Locksmith: TRADE("locksmiths", "Can you get here in the next hour?", "locksmith"),
  "Appliance repair": TRADE("appliance repair businesses", "Can you fix a washing machine this week?", "repair company"),
  "Pest control": TRADE("pest control companies", "How quickly can you come out?", "pest control company"),
  Garage: TRADE("garages", "Can you fit in a service this week?", "garage"),
  Trades: TRADE("tradespeople", "Can you give me a quote?", "tradesperson"),
  Gym: SERVICE("gyms", "Do you have a free trial?"),
  "Yoga & Pilates": SERVICE("yoga and Pilates studios", "Which class suits a beginner?"),
  Solicitor: SERVICE("solicitors", "How much do you charge for a will?"),
  "Estate agent": SERVICE("estate agents", "Can I book a viewing this weekend?"),
  "Hair salon": SERVICE("hair salons", "Have you anything free on Saturday?"),
  Barber: SERVICE("barbers", "Can I get in this afternoon?"),
  Accountant: SERVICE("accountants", "Can you do my tax return this year?"),
  "Driving school": SERVICE("driving schools", "Have you lessons before my test?"),
  "Pet grooming": SERVICE("dog groomers", "Have you any space next week?"),
  Other: SERVICE("local businesses", "Are you open on Saturdays?"),
};

/** Same split as the Apps Script since the 30 Nov pivot (ADS_NICHES in Code.gs). */
export const ADS_NICHES = ["Gym", "Yoga & Pilates", "Solicitor", "Estate agent", "Hair salon", "Barber", "Accountant", "Driving school", "Pet grooming", "Other"];
export const CLINIC_NICHES = ["Aesthetics", "Dental", "Physio", "Optician", "Vet", "Audiology", "Podiatry"];

export const offerFor = (niche: string): Offer => (niche === "Dental" ? "dental" : ADS_NICHES.includes(niche) ? "ads" : "receptionist");

/** Every email ends with this, so anyone can opt out with one word (MARKER in Code.gs matches it). */
export const OPT_OUT = "If it's not for you, just say and I won't email again.";

export const SEQUENCES: Record<Offer, ColdStep[]> = {
  receptionist: [
    {
      step: 1,
      dayAfterFirst: 0,
      subject: "Missed calls at {{business}}",
      body:
        "Hi {{greeting}},\n\n{{hook}}\n\nWhen someone rings {{busy}} and nobody answers, most don't leave a voicemail. They {{lost}}.\n\n" +
        "Ringly answers those calls as {{business}}, handles the usual questions and texts you the {{request}} straight away.\n\n" +
        "Worth a quick look?\n\n{{sender_first}}\nRingly",
    },
    {
      step: 2,
      dayAfterFirst: 3,
      subject: "",
      body:
        "Hi {{greeting}},\n\nOne idea: I set up a version that answers as {{business}}, and you ring it yourself to hear how it handles " +
        "\"{{example}}\". It costs nothing to try.\n\nShall I set it up?\n\n{{sender_first}}",
    },
    {
      step: 3,
      dayAfterFirst: 10,
      subject: "",
      body:
        "Hi {{greeting}},\n\nI haven't heard back, so I'll guess missed calls aren't a problem at {{business}} right now, and I'll leave it there.\n\n" +
        "If that changes, just reply to this email.\n\n{{sender_first}}",
    },
  ],
  dental: [
    {
      step: 1,
      dayAfterFirst: 0,
      subject: "Unbooked treatment plans at {{business}}",
      body:
        "Hi {{greeting}},\n\n{{hook}}\n\nMost practices hand out implant, Invisalign and crown plans every week that never get booked, and reception is too busy to chase them.\n\n" +
        "Ringly follows up each one by phone and text in {{business}}'s name, answers the cost questions and books interested patients back in.\n\n" +
        "We're looking for three Irish practices to try it free for 30 days. Worth a 10-minute chat?\n\n{{sender_first}}\nRingly",
    },
    {
      step: 2,
      dayAfterFirst: 3,
      subject: "",
      body:
        "Hi {{greeting}},\n\nTo make it concrete: you'd give us last month's unbooked plans, and we'd show you how many of those patients we booked back in. " +
        "If it books nothing, you pay nothing.\n\nWould that be worth trying at {{business}}?\n\n{{sender_first}}",
    },
    {
      step: 3,
      dayAfterFirst: 10,
      subject: "",
      body:
        "Hi {{greeting}},\n\nI haven't heard back, so I'll assume the timing isn't right for {{business}}, and I'll leave it there.\n\n" +
        "If unbooked plans ever become a headache, just reply to this email.\n\n{{sender_first}}",
    },
  ],
  ads: [
    {
      step: 1,
      dayAfterFirst: 0,
      subject: "More enquiries for {{business}}",
      body:
        "Hi {{greeting}},\n\nMost people looking for {{many}}{{town_in}} start on Google, Facebook or Instagram, and contact whoever shows up first.\n\n" +
        "Ringly sets up and runs Meta and Google ads for local businesses like {{business}}. You approve every ad, and the ad budget goes from you straight to Meta and Google.\n\n" +
        "Worth a 15-minute chat?\n\n{{sender_first}}\nRingly",
    },
    {
      step: 2,
      dayAfterFirst: 3,
      subject: "",
      body:
        "Hi {{greeting}},\n\nOne idea for {{business}}: a simple ad shown to people{{town_in}} looking for {{many}}, that lets them call or message you in one tap.\n\n" +
        "I'm happy to sketch it out for free. Want me to?\n\n{{sender_first}}",
    },
    {
      step: 3,
      dayAfterFirst: 10,
      subject: "",
      body:
        "Hi {{greeting}},\n\nI haven't heard back, so I'll assume it's not the right time for {{business}}, and I'll leave it there.\n\n" +
        "If you ever want more enquiries from Google or Facebook, just reply to this email.\n\n{{sender_first}}",
    },
  ],
};

/** The rendered email. Leaves no {{gap}}: render() throws instead, so a broken script never goes out. */
export function render(step: ColdStep, lead: ColdLead, senderName: string): { subject: string; body: string } {
  const w = WORDS[lead.niche] ?? WORDS.Other;
  const town = lead.location.trim();
  const v: Record<string, string> = {
    greeting: lead.name || "there",
    business: lead.business,
    hook: lead.hook.trim(),
    town_in: town ? ` in ${town}` : "",
    many: w.many,
    busy: w.busy,
    request: w.request,
    lost: w.lost,
    example: w.example.replace(/[?.]$/, "") + "?",
    sender_first: senderName.trim().split(/\s+/)[0] || "Colm",
  };
  const fill = (s: string) =>
    s
      .replace(/\{\{(\w+)\}\}/g, (m, k: string) => (k in v ? v[k] : m))
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  const subject = fill(step.subject);
  // Step 3 already says it's the last email, so the opt-out line would only repeat it.
  const body = step.step === 3 ? fill(step.body) : `${fill(step.body)}\n\n${OPT_OUT}`;
  if (/\{\{/.test(subject + body)) throw new Error(`Step ${step.step} left a {{gap}}.`);
  return { subject, body };
}

/* ---- checks the Scripts tab shows next to each email ---- */

/** Words a reader sees, without the opt-out line and sign-off name. */
export function wordCount(body: string): number {
  return body.replace(OPT_OUT, "").trim().split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;
}

/* Words spam filters and busy owners both dislike in a cold email. */
const SPAMMY = /\b(free!|guarantee[d]?|act now|limited time|100%|risk[- ]free|click here|buy now|cash|winner|urgent|no obligation|best price|cheap|discount|offer expires|\$\$|€€)\b/gi;

export type ScriptCheck = { words: number; links: number; spammy: string[]; questions: number; ok: boolean; notes: string[] };

export function checkScript(subject: string, body: string, step: number): ScriptCheck {
  const words = wordCount(body);
  const links = (body.match(/https?:\/\/|www\./gi) ?? []).length;
  const spammy = [...new Set((`${subject} ${body}`.match(SPAMMY) ?? []).map((s) => s.toLowerCase()))];
  const questions = (body.replace(OPT_OUT, "").match(/\?/g) ?? []).length;
  const limit = step === 1 ? 90 : 60;
  const notes: string[] = [];
  if (words > limit) notes.push(`${words} words: aim for under ${limit}.`);
  if (links) notes.push("Has a link: links in cold email hurt delivery. Leave them for the reply.");
  if (spammy.length) notes.push(`Spammy words: ${spammy.join(", ")}.`);
  // The closing-the-loop email (step 3) deliberately asks nothing: it lets them say no, or reply when ready.
  if (questions === 0 && step < 3) notes.push("No question: end with one easy question.");
  if (questions > 2) notes.push(`${questions} questions: one is enough.`);
  if (subject && subject.length > 50) notes.push("Subject is long: under 50 characters reads better on a phone.");
  return { words, links, spammy, questions, ok: notes.length === 0, notes };
}

export const SAMPLE_LEADS: Record<Offer, ColdLead> = {
  receptionist: { business: "Mallow Physio", name: "Aoife", niche: "Physio", location: "Mallow", hook: "Saw that your site asks people to ring to book." },
  dental: { business: "Riverside Dental", name: "", niche: "Dental", location: "Limerick", hook: "" },
  ads: { business: "Northside Barbers", name: "Darren", niche: "Barber", location: "Cork", hook: "" },
};
