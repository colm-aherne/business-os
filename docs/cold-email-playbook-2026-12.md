# Ringly cold email playbook (7 Dec 2026)

What the v7 Zoho sequence is built on, and how to judge it. The scripts live in `src/lib/ringly/cold-scripts.ts`, and the sender lives in `src/lib/ringly/cold-sender.ts`.

## Ringly's own evidence (weigh this first)

- **v5** (Oct to Nov): vague subjects and a website chat pitch. About 960 sends, **0 interested replies**.
- **v6** (Nov 19 to Dec 6): a phone or receptionist pitch with the clinic name in the subject. About 600 sends, **0 interested replies**.
- **The med spa "Missed calls at <clinic>" emails**: short, sent only to aesthetics and skin clinics. **5 replies from about 56, and 3 warm leads** (Anne Hegarty, WellDoc, Kerry Skin).
- Takeaway: a short email, a clinic audience and one concrete problem got all the interest. v7 copies that shape.

## What the research says

Most of these numbers come from cold email tool vendors with something to sell. Treat them as rough guides, not facts.

- **Reply rates.** Typical figures run from 0.5% to 5%, and they vary mostly because vendors count replies differently. Hunter reports a 4.5% average; Belkins reports 0.45% for strict cold sends to new contacts. The useful measure for us is **interested replies per business emailed**. Ignore opens, because Apple Mail Privacy inflates them.
- **Length.** Under 100 words (Gong). The best senders average under 80 words in the first email (Instantly). v7 first emails run 55 to 75 words.
- **List quality and personalisation** have the biggest effect, and small, targeted batches do better than big blasts (Woodpecker). This backs clinics first, a true opening line from the lead finder, and 5 to 20 a day per mailbox.
- **Sequence.** A short bump, then a polite "closing the loop" email. The last email often gets the most replies, because it makes "no" easy to say (LeadHaste, Lemlist). v7 sends day 0, day 3 and day 10, all in one thread.
- **First email.** No links, no prices, one easy question, plain text. Links and tracking pixels hurt delivery.

## Deliverability (the Zoho choice)

- The research says to send cold email from a **separate lookalike domain**, warm each new inbox up over 2 to 4 weeks, and keep each inbox to **about 20 to 40 a day**. It also says to set up SPF, DKIM and DMARC, and keep spam complaints under 0.1%.
- **Colm chose @ringly.ie Zoho mailboxes (free plan).**
  - Risk: bounces and spam reports land on ringly.ie itself, so they affect every ringly.ie mailbox and the website form.
  - Zoho's limits page also says bulk sending isn't allowed on its plans.
  - The free plan allows 5 users, and all 5 are taken (colm.aherne@, donnacha.howard@, joey.sharkey@, kieran.dineen@, info@). A new sender needs a paid plan, or an existing mailbox connected as the sender.
  - DKIM was not set up on ringly.ie (checked 7 Dec). A key with selector `zmail` was generated in Zoho; it works once the TXT record `zmail._domainkey` is added in Cloudflare and verified in Zoho Mail Admin. SPF and DMARC (`p=none`) were already in place.
- **What the sender does to limit the risk:**
  - Warm-up: 5 a day in week 1, 10 in week 2, 15 in week 3, then the mailbox's own limit. The default is 20 and the hard cap is 40.
  - At least 12 minutes between emails from one mailbox, weekdays 09:30 to 16:30 only.
  - It switches a mailbox off by itself when more than 5% of the last 7 days' emails bounced (once at least 10 were sent).
  - It never sends a second email to the same business domain.
- **Check before switching on:** in Zoho Mail Admin → Domains → ringly.ie → Email configuration, confirm SPF and DKIM show as verified, and add a DMARC record (`v=DMARC1; p=none; rua=mailto:info@ringly.ie`) if there isn't one.
- **If replies stay at zero after about 300 sends,** or anything bounces a lot, move cold email to a separate domain (for example getringly.ie, on Zoho Mail Lite at about €1 per user per month). Only the mailbox addresses change.

## The offers (from the 30 Nov pivot)

- **receptionist:** clinics and trades. Subject: "Missed calls at {business}".
- **dental:** Irish dental only. Subject: "Unbooked treatment plans at {business}". Offers a free 30-day pilot.
- **ads:** gyms, salons, solicitors, estate agents, accountants and other services. Subject: "More enquiries for {business}". It makes no claims about results, because Ringly has no ads track record yet.
- No offer mentions websites or prices.

## How to judge it

- Use **Cold email → Zoho sending**: interested replies per offer, and which step got the reply.
- Give a version about 150 sends per offer before changing it. At 5 to 20 a day that takes about 2 to 4 weeks.

## Sources

- [Hunter: The State of Cold Email](https://hunter.io/the-state-of-cold-email)
- [Belkins: B2B cold email response rates 2026](https://belkins.io/blog/cold-email-response-rates)
- [Gong Labs: Does cold email still work?](https://www.gong.io/resources/labs/does-cold-email-even-work-any-more-heres-what-the-data-says/)
- [Instantly: benchmark report](https://instantly.ai/report-page)
- [Woodpecker: cold email statistics](https://woodpecker.co/blog/cold-email-statistics/)
- [Reply.io: average cold email response rate](https://reply.io/blog/how-to-improve-your-email-response-rate/)
- [Saleshandy: 30M cold emails analysed](https://saleshandy.com/blog/cold-email-statistics/)
- [LeadHaste: cold email sequence for dental](https://leadhaste.com/blog/cold-email-sequence-for-dental)
- [Lemlist: how to pitch to doctors](https://www.lemlist.com/blog/how-to-pitch-to-doctors)
- [LeadHaste: Google Workspace cold email limits 2026](https://leadhaste.com/blog/google-workspace-cold-email-limits-2026)
- [Prospeo: how to warm up an email address](https://prospeo.io/s/how-to-warm-up-an-email-address)
- [Zoho Mail limits and policies](https://www.zoho.com/mail/help/adminconsole/rates-and-limits.html)
- [Zoho Mail API: send an email](https://www.zoho.com/mail/help/api/post-send-an-email.html) and [reply to an email](https://www.zoho.com/mail/help/api/post-reply-to-an-email.html)
