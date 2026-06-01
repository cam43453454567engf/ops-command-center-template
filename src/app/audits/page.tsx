import { redirect } from "next/navigation";

export default function AuditsRedirect() {
  redirect("/sales/team?tab=audits");
}
