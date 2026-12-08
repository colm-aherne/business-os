import { redirect } from "next/navigation";

/** The Socials page moved to /social (Dec 2026); old links and bookmarks land there. */
export default function OldSocialsPage() {
  redirect("/social");
}
