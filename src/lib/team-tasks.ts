/*
 * Team tasks: the pure part (no database, no network), so it can be tested on its own. The owner writes each task
 * and picks who does it on /team; nothing is found or assigned automatically.
 */

export type Employee = { id: string; name: string; email: string; handles: string; active: boolean };

/** A WhatsApp-ready list of someone's open tasks. */
export function shareText(name: string, tasks: { title: string; due_date: string | null; description: string | null }[]): string {
  if (tasks.length === 0) return `Hi ${name}, nothing on your Ringly list right now.`;
  const lines = tasks.map((t, i) => {
    const email = t.description?.match(/^Their email: (.+)$/m)?.[1];
    return `${i + 1}. ${t.title}${t.due_date ? ` (by ${t.due_date})` : ""}${email ? ` – ${email}` : ""}`;
  });
  return [`Hi ${name}, your Ringly tasks:`, ...lines, "Tell me when each is done."].join("\n");
}
