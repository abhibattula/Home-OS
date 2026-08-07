import { Wrench } from "lucide-react";

import { ComingSoon } from "@/components/layout/ComingSoon";

// Stub so portal nav never 404s — request submission lands in US4 (T053).
export default function PortalMaintenancePage() {
  return (
    <ComingSoon
      icon={Wrench}
      title="Maintenance"
      description="Submit requests with photos and follow their progress here — arrives with the maintenance milestone (US4)."
    />
  );
}
