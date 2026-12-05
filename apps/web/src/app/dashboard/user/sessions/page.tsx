import type { Metadata } from "next";
import { SessionsView } from "@/features/auth/components/SessionsView";

export const metadata: Metadata = {
  title: "Sessions | Brakebit",
};

export default function DashboardSessionsPage() {
  return <SessionsView />;
}
