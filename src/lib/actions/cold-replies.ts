"use server";

import { z } from "zod";
import { SENDERS } from "@/lib/ringly/config";
import { coldEmailRow } from "@/lib/ringly/needs-you";
import { createContact } from "./crm";
import { actionContext, adminOnly, failed, type ActionResult } from "./shared";

/** Inbox key of a cold-email reply: "<sending account>|<Gmail thread id>". */
const KEY = /^([^|\s]+@[^|\s]+)\|([\w-]{6,40})$/;

/**
 * Adds a lead who replied to a cold email to Leads (the CRM). Only the key comes from the browser: the row is re-read
 * from that account's Outreach sheet on the server, then saved through createContact, so the usual validation,
 * duplicate-email check and activity log all apply.
 */
export async function addColdReplyToCrm(key: string): Promise<ActionResult<{ id: string }>> {
  const { business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  const k = KEY.exec(key);
  if (!k || !SENDERS.includes(k[1])) return failed("Unknown reply.");
  const [, account, threadId] = k;

  let row;
  try {
    row = await coldEmailRow(supabase, business.id, account, threadId);
  } catch (e) {
    return failed("Couldn't read that reply from the outreach sheet.", e as Error);
  }
  if (!row || !row.email) return failed("That reply isn't in the outreach sheet any more.");

  const { data: stage } = await supabase
    .from("pipeline_stages")
    .select("id")
    .eq("business_id", business.id)
    .eq("is_won", false)
    .eq("is_lost", false)
    .order("position")
    .limit(1)
    .maybeSingle();

  const email = row.email.trim().toLowerCase();
  const domain = email.split("@")[1] ?? "";
  const freeMail = /^(gmail|googlemail|hotmail|outlook|live|yahoo|icloud|me|eircom|aol|protonmail)\./i.test(domain);
  const [first, ...rest] = (row.contact || "").split(/\s+/).filter(Boolean);
  const notes = [
    `Replied to cold email from ${account}${row.lastReplyDate ? `, ${row.lastReplyDate.replace("T", " ").slice(0, 16)}` : ""}.`,
    row.subject ? `Subject: ${row.subject}` : "",
    row.niche ? `Niche: ${row.niche}` : "",
    row.location ? `Location: ${row.location}` : "",
    "",
    row.lastReplySnippet || "(no message)",
  ]
    .filter((l, i) => l || i === 4)
    .join("\n")
    .slice(0, 10000);

  const fd = new FormData();
  const put = (name: string, v: string | null | undefined) => v && fd.set(name, v);
  put("first_name", (first ?? row.business ?? email.split("@")[0]).slice(0, 80));
  put("last_name", rest.join(" ").slice(0, 80));
  put("company", row.business?.slice(0, 120));
  put("email", z.email().safeParse(email).success ? email.slice(0, 200) : null);
  put("website", freeMail || !domain ? null : `https://${domain}`.slice(0, 200));
  put("contact_type", "lead");
  put("lead_source", "Cold email reply");
  put("priority", ["Interested", "Call booked"].includes(row.status) ? "high" : "medium");
  put("tags", ["cold email", row.niche].filter(Boolean).join(", ").slice(0, 200));
  put("stage_id", stage?.id ? String(stage.id) : null);
  put("notes", notes);

  const r = await createContact({ ok: false }, fd);
  if (!r.ok && r.fieldErrors?.email?.includes("already exists")) return failed("This person is already in Leads.");
  if (!r.ok) {
    const detail = r.fieldErrors ? Object.values(r.fieldErrors)[0] : undefined;
    return failed(detail ?? r.message ?? "Couldn't add this lead.");
  }
  return { ok: true, message: "Added to Leads", data: r.data };
}
