import { AdminGate } from "@/components/auth/admin-gate";

/** Owner and admins only: website leads hold people's contact details. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <AdminGate>{children}</AdminGate>;
}
