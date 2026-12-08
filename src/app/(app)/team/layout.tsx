import { AdminGate } from "@/components/auth/admin-gate";

/** Owner and admins only: they give out the work. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <AdminGate>{children}</AdminGate>;
}
