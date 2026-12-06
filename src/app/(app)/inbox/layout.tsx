import { AdminGate } from "@/components/auth/admin-gate";

/** Owner and admins only: the inbox holds people's emails. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <AdminGate>{children}</AdminGate>;
}
