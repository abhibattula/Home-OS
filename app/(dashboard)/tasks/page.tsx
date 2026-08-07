import { ListChecks } from "lucide-react";

import { ComingSoon } from "@/components/layout/ComingSoon";

// Stub so the primary nav never 404s — real tasks land in US5 (T061).
export default function TasksPage() {
  return (
    <ComingSoon
      icon={ListChecks}
      title="Tasks"
      description="To-dos, recurring upkeep, and materialized reminders arrive with the calendar milestone (US5)."
    />
  );
}
