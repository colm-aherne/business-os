import type { Metadata } from "next";
import { Suspense } from "react";
import { ListSkeleton } from "@/components/list-skeleton";
import { OutreachApp } from "./_components/outreach-app";

export const metadata: Metadata = { title: "Cold email" };

/**
 * Ringly outreach, ported from the Ringly Apps Script / Netlify dashboard. Everything loads in the browser from
 * /api/outreach, one request per sending account, so a slow account never holds up the page.
 */
export default function OutreachPage() {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <OutreachApp />
    </Suspense>
  );
}
