import { Suspense } from "react";
import { CommandCenter } from "@/components/command-center/CommandCenter";

export default function OpsPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-surface-base" />}>
      <CommandCenter />
    </Suspense>
  );
}
