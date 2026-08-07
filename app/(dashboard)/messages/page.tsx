import { MessageSquare } from "lucide-react";

import { ComingSoon } from "@/components/layout/ComingSoon";

// Stub so the primary nav never 404s — realtime messaging lands in US4 (T055).
export default function MessagesPage() {
  return (
    <ComingSoon
      icon={MessageSquare}
      title="Messages"
      description="Property and maintenance threads with live delivery arrive with the maintenance milestone (US4)."
    />
  );
}
