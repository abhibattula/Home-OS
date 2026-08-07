import type { LucideIcon } from "lucide-react";

import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/** Empty-state stub for primary nav destinations that land in later stories. */
export function ComingSoon({
  icon: Icon,
  title,
  description,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
}) {
  return (
    <Card className="items-center py-12 text-center">
      <CardHeader className="items-center">
        <Icon className="mx-auto size-8 text-muted-foreground" />
        <CardTitle>{title}</CardTitle>
        <CardDescription className="max-w-sm">{description}</CardDescription>
      </CardHeader>
    </Card>
  );
}
