import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { SocialsView } from "./_components/socials-view";

export const metadata: Metadata = { title: "Socials" };

/**
 * Ringly's social autopilot (ringly-outreach/src/Autopost.gs): what's planned, what went out, skip a post, and the
 * on/off switch. The data loads in the browser from /api/outreach/social.
 */
export default function SocialsPage() {
  return (
    <>
      <PageHeader
        title="Socials"
        description="Ringly's Facebook, Instagram and TikTok posts. The autopilot writes tomorrow's posts each evening and posts each one at its time; skip any you don't want before it goes out."
      />
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <SocialsView />
      </Suspense>
    </>
  );
}
