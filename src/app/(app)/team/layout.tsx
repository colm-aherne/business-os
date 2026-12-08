import { AdminGate } from "@/components/auth/admin-gate";

/** Owner and admins only: Find work reads the inbox and cold-email replies. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <AdminGate>{children}</AdminGate>;
}
