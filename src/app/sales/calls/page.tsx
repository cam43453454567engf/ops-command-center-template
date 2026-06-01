import { redirect } from "next/navigation";

export default function SalesCallsRedirect() {
  redirect("/sales/team?tab=grading");
}
