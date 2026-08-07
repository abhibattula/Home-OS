import Link from "next/link";
import { Plus, Wrench } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * Portal maintenance landing (T053). Submission works from here today; the
 * list of a tenant's own requests, their status and the thread land with
 * T054/T055 — this page is deliberately a door, not a placeholder for one.
 */
export default async function PortalMaintenancePage({
  params,
}: {
  params: Promise<{ propertyId: string }>;
}) {
  const { propertyId } = await params;

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          Maintenance
        </h1>
        <p className="text-sm text-muted-foreground">
          Report something broken and follow what happens next.
        </p>
      </div>

      <Card className="items-center py-12 text-center">
        <CardHeader className="items-center">
          <Wrench className="mx-auto size-8 text-muted-foreground" />
          <CardTitle>Something not working?</CardTitle>
          <CardDescription className="max-w-sm">
            Describe it, add a photo, and it reaches whoever looks after this
            property straight away. Your open requests and the conversation
            about them appear here shortly.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button render={<Link href={`/portal/${propertyId}/maintenance/new`} />}>
            <Plus data-icon="inline-start" />
            Report an issue
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
