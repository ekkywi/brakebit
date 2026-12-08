import type { Metadata } from "next";
import { AccountHub } from "@/features/dashboard/components/AccountHub";

export const metadata: Metadata = {
  title: "Account | Brakebit",
};

export default function DashboardAccountPage() {
  return <AccountHub />;
}
