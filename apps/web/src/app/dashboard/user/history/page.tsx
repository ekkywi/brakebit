import type { Metadata } from "next";
import { CheckHistoryView } from "@/features/token-check/components/CheckHistoryView";

export const metadata: Metadata = {
  title: "Your history | Brakebit",
};

export default function DashboardCheckHistoryPage() {
  return <CheckHistoryView />;
}
