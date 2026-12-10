import { AdminGate } from "@/components/auth/admin-gate";

/** Owner and admins only: it writes outreach emails and can save Gmail drafts. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <AdminGate>{children}</AdminGate>;
}
