import { MessageSquare } from "lucide-react";

import { ComingSoon } from "@/components/layout/ComingSoon";

// Stub so portal nav never 404s — realtime chat lands in US4 (T055).
export default function PortalMessagesPage() {
  return (
    <ComingSoon
      icon={MessageSquare}
      title="Messages"
      description="Chat with the property manager without refreshing — arrives with the maintenance milestone (US4)."
    />
  );
}
