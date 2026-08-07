"use client";
/**
 * Live extraction status (T046, FR-011) — the progress bar for an
 * `extraction_jobs` row.
 *
 * The job row *is* the progress bar (lib/db/extraction.ts): the worker runs
 * out-of-process, so the only honest way to show where it has got to is to
 * watch the row. This subscribes to `postgres_changes` filtered to one job id
 * (contracts/api-routes.md §Realtime channels) and calls `router.refresh()`
 * when the job finishes, so the server component above re-renders with the
 * result and the review form appears without a manual reload.
 *
 * Realtime is a nice-to-have, never a requirement: a poll runs alongside the
 * subscription, so a blocked WebSocket costs a few seconds of latency rather
 * than a stuck screen. RLS applies to the replicated row exactly as it does to
 * a SELECT, so a subscriber only ever sees a job it could have read anyway.
 */
import * as React from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck, Loader, RefreshCw } from "lucide-react";

import { retryExtraction } from "@/lib/db/extraction";
import type { Enums } from "@/lib/db";
import { createClient } from "@/lib/supabase/client";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

type JobStatus = Enums<"job_status">;

/** How often the fallback poll asks, while the job is still running. */
const POLL_MS = 4000;

const LABELS: Record<JobStatus, string> = {
  queued: "Queued — waiting for the reader",
  processing: "Reading the document…",
  succeeded: "Read — check every field below",
  failed: "The read failed",
};

function isTerminal(status: JobStatus): boolean {
  return status === "succeeded" || status === "failed";
}

function configured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL);
}

export function ExtractionStatus({
  jobId,
  propertyId,
  initialStatus,
  initialError,
  canRetry,
}: {
  jobId: string;
  propertyId: string;
  initialStatus: JobStatus;
  initialError: string | null;
  /** Only owner|manager may re-queue; the policy decides, this just hides it. */
  canRetry: boolean;
}) {
  const router = useRouter();
  const [status, setStatus] = React.useState<JobStatus>(initialStatus);
  const [error, setError] = React.useState<string | null>(initialError);
  const [live, setLive] = React.useState(false);
  const [retrying, startRetry] = React.useTransition();
  const [retryError, setRetryError] = React.useState<string | null>(null);

  // A ref, not state: the effect must run exactly once, and this is the flag
  // that stops the poll and the subscription doing any more work.
  const settled = React.useRef(isTerminal(initialStatus));

  React.useEffect(() => {
    if (settled.current || !configured()) return;

    const supabase = createClient();
    let cancelled = false;

    const apply = (row: { status?: unknown; error?: unknown }) => {
      if (cancelled || typeof row.status !== "string") return;
      const next = row.status as JobStatus;
      setStatus(next);
      setError(typeof row.error === "string" ? row.error : null);
      if (isTerminal(next)) {
        settled.current = true;
        // The result now exists; let the server component render it.
        router.refresh();
      }
    };

    const channel = supabase
      .channel(`extraction-job-${jobId}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "extraction_jobs",
          filter: `id=eq.${jobId}`,
        },
        (payload) => apply(payload.new as Record<string, unknown>),
      )
      .subscribe((state) => {
        if (!cancelled) setLive(state === "SUBSCRIBED");
      });

    const timer = window.setInterval(async () => {
      if (settled.current) return;
      const { data } = await supabase
        .from("extraction_jobs")
        .select("status, error")
        .eq("id", jobId)
        .maybeSingle();
      if (data) apply(data);
    }, POLL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [jobId, router]);

  function onRetry() {
    startRetry(async () => {
      const formData = new FormData();
      formData.set("jobId", jobId);
      formData.set("propertyId", propertyId);
      const result = await retryExtraction(formData);
      if (result.ok) {
        setRetryError(null);
        setError(null);
        setStatus("queued");
        settled.current = false;
        router.refresh();
      } else {
        setRetryError(result.error ?? "That extraction could not be retried.");
      }
    });
  }

  const running = !isTerminal(status);

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {status === "succeeded" ? (
          <Badge
            variant="outline"
            className="border-cedar/30 bg-cedar/10 text-cedar"
          >
            <CircleCheck data-icon="inline-start" />
            {LABELS.succeeded}
          </Badge>
        ) : status === "failed" ? (
          <Badge variant="destructive">
            <CircleAlert data-icon="inline-start" />
            {LABELS.failed}
          </Badge>
        ) : (
          <Badge variant="secondary">
            <Loader data-icon="inline-start" className="animate-spin" />
            {LABELS[status]}
          </Badge>
        )}

        {running && !live ? (
          <span className="text-xs text-muted-foreground">
            Live updates unavailable — checking every few seconds.
          </span>
        ) : null}
      </div>

      {status === "failed" ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>The document could not be read</AlertTitle>
          <AlertDescription className="grid gap-2">
            <span>{error ?? "The reader gave no reason."}</span>
            <span className="text-xs">
              Nothing was written to your records — the file is filed exactly as
              it was.
            </span>
            {canRetry ? (
              <span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onRetry}
                  disabled={retrying}
                >
                  <RefreshCw data-icon="inline-start" />
                  {retrying ? "Re-queueing…" : "Retry"}
                </Button>
              </span>
            ) : null}
            {retryError ? <span role="alert">{retryError}</span> : null}
          </AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}
