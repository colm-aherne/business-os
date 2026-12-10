import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { EmailResearcher } from "@/components/research/email-researcher";

export const metadata: Metadata = { title: "Research" };

/**
 * Research any business from its website and write its personalised cold email. Reading and drafting change nothing;
 * the buttons copy it, save it to Gmail Drafts or add the business to Leads. Nothing is ever sent from here.
 */
export default async function ResearchPage({ searchParams }: PageProps<"/research">) {
  const sp = await searchParams;
  const url = typeof sp.url === "string" ? sp.url : "";
  return (
    <>
      <PageHeader
        title="Research & write"
        description="Paste a business's website. Business OS reads it (home, about, team, contact, booking and services pages), pulls out what's true about them, and writes a short personalised cold email from only those facts. Nothing is sent: copy it, save it to Gmail Drafts or add them to Leads."
      />
      <EmailResearcher defaultUrl={url} />
    </>
  );
}
