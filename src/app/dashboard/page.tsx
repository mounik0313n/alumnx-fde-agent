import { redirect } from "next/navigation";
import { getSession } from "@/server/auth/session";
import { getDashboard, type DashboardData } from "@/server/dashboard/queries";
import Dashboard from "@/components/dashboard/Dashboard";

export const metadata = { title: "Dashboard · Alumnx Assistant" };

export default async function DashboardPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");
  let initial: DashboardData | null = null;
  try {
    initial = await getDashboard("7d");
  } catch (e) {
    console.error("dashboard initial load failed", e);
  }
  return <Dashboard initial={initial} />;
}
