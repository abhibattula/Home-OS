"use client";
/**
 * Retry the AI read of a request (T054, Constitution P3).
 *
 * A triage that never arrived is a missing card, not a broken request: the
 * submission deliberately fires the model call and forgets it
 * (`dispatchTriage` in lib/db/maintenance.ts), so a model that was down when
 * the leak was reported leaves the request perfectly usable and this button
 * un-greyed.
 *
 * It calls `triageRequest` directly — the same server function POST
 * /api/ai/triage wraps — so the retry runs under the caller's own RLS client
 * and obeys the same "a human beats the model" rule: a request somebody has
 * since triaged or assigned answers 409 rather than being overwritten.
 */
import * as React from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";

import { triageRequest } from "@/lib/db/maintenance";
import { Button } from "@/components/ui/button";

export function RetryTriageButton({
  requestId,
  label = "Read it again",
}: {
  requestId: string;
  label?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);

  function retry() {
    startTransition(async () => {
      const result = await triageRequest(requestId);
      if (result.ok) {
        setError(null);
        router.refresh();
        return;
      }
      setError(result.error);
    });
  }

  return (
    <div className="grid gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-fit"
        disabled={pending}
        onClick={retry}
      >
        <Sparkles data-icon="inline-start" />
        {pending ? "Reading…" : label}
      </Button>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
