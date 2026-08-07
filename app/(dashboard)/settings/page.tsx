import { Settings } from "lucide-react";

import { ComingSoon } from "@/components/layout/ComingSoon";

// Stub so the primary nav never 404s — account settings (profile, push
// opt-in, contractors phonebook) land in US2/US5 (T037, T063).
export default function SettingsPage() {
  return (
    <ComingSoon
      icon={Settings}
      title="Settings"
      description="Account settings, notification preferences, and your contractor phonebook arrive in later milestones. Per-property member management already lives in each property's Settings tab."
    />
  );
}
