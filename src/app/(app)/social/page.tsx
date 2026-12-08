import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { loadSocialPerformance } from "@/lib/data/social-performance";
import { SocialsView } from "./_components/socials-view";

export const metadata: Metadata = { title: "Social" };

/**
 * Ringly's social autopilot (ringly-outreach/src/Autopost.gs): what's planned, what went out, skip a post, and the
 * on/off switch. The data loads in the browser from /api/outreach/social.
 */
export default function SocialPage() {
  return (
    <>
      <PageHeader
        title="Social"
        description="Every Instagram, Facebook and TikTok post Ringly puts out: what went out, what failed and the content mix. Below it, the autopilot's queue, where you can skip a post before it goes out."
      />
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <Social />
      </Suspense>
    </>
  );
}

async function Social() {
  const performance = await loadSocialPerformance();
  return <SocialsView performance={performance} />;
}
