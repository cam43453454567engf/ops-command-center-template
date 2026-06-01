import { redirect } from "next/navigation";

export default function SalesCallsRedirect() {
  redirect("/crm?view=calls");
}
