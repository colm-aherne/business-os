import { AdminGate } from "@/components/auth/admin-gate";

/** Owner and admins only (team roles: supabase/migrations/…_phase6_team.sql). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <AdminGate>{children}</AdminGate>;
}
