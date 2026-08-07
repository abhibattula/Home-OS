"use client";
/**
 * The one-click share switch on a document (T034, FR-012).
 *
 * `shared_with_tenants` is the whole tenant-visibility story — the SELECT
 * policy in 0005_assets_docs_money.sql reads nothing else — so it deserves to
 * be a single button rather than something buried in an edit dialog.
 */
import * as React from "react";
import { Eye, EyeOff } from "lucide-react";

import { setDocumentShared } from "@/lib/db/documents";
import { Button } from "@/components/ui/button";

export function DocumentShareToggle({
  propertyId,
  documentId,
  shared,
}: {
  propertyId: string;
  documentId: string;
  shared: boolean;
}) {
  const [pending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      const result = await setDocumentShared(formData);
      setError(result.ok ? null : (result.error ?? "Could not change sharing."));
    });
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-2">
      <input type="hidden" name="propertyId" value={propertyId} />
      <input type="hidden" name="id" value={documentId} />
      {/* Submitting posts the opposite of the current state. */}
      <input
        type="hidden"
        name="shared_with_tenants"
        value={shared ? "" : "on"}
      />
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">
          {shared
            ? "Visible to every member of this property, including tenants and family."
            : "Owner and manager only. Nobody in the portal can see it."}
        </p>
        <Button type="submit" variant="outline" size="sm" disabled={pending}>
          {shared ? <EyeOff data-icon="inline-start" /> : <Eye data-icon="inline-start" />}
          {pending ? "Saving…" : shared ? "Stop sharing" : "Share with members"}
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </form>
  );
}
