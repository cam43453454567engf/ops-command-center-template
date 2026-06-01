import { redirect } from "next/navigation";

export default function SalesCoachingRedirect() {
  redirect("/sales/team?tab=coaching");
}
