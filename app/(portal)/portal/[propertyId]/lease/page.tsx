import { FileText } from "lucide-react";

import { ComingSoon } from "@/components/layout/ComingSoon";

// Stub so portal nav never 404s — the tenant lease view lands in US2 (T038).
export default function PortalLeasePage() {
  return (
    <ComingSoon
      icon={FileText}
      title="Lease"
      description="Your lease terms and documents shared with you appear here — arrives with the structure milestone (US2)."
    />
  );
}
