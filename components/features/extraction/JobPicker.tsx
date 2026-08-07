/**
 * "Which document?" (T046).
 *
 * A review screen is always about one job, but the way in is not always a
 * link that carries one: "Fill from document" on a lease knows the lease, not
 * the paperwork. This lists the reads HomeOS has already done on this
 * property's documents so the reviewer can pick the right one.
 *
 * Server component — it renders links, holds no state, and the jobs it is
 * given have already been through RLS.
 */
import Link from "next/link";
import { FileText } from "lucide-react";

import type { JobSummary } from "@/lib/db/extraction";
import { formatIsoDate } from "@/lib/utils/format";
import { Badge } from "@/components/ui/badge";

const STATUS_LABELS = {
  queued: "Queued",
  processing: "Reading",
  succeeded: "Read",
  failed: "Failed",
} as const;

export function JobPicker({
  jobs,
  basePath,
  emptyMessage,
}: {
  jobs: JobSummary[];
  /** Review route; the chosen job is appended as `?job=`. */
  basePath: string;
  emptyMessage: string;
}) {
  if (jobs.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-border px-3 py-8 text-center text-sm text-muted-foreground">
        {emptyMessage}
      </p>
    );
  }

  return (
    <ul className="grid gap-2">
      {jobs.map((job) => (
        <li key={job.id}>
          <Link
            href={`${basePath}?job=${job.id}`}
            className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border px-3 py-2.5 transition-colors hover:border-cedar/40"
          >
            <FileText className="size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">
                {job.document_title}
              </p>
              <p className="text-xs text-muted-foreground">
                Read {formatIsoDate(job.created_at.slice(0, 10))}
              </p>
            </div>
            <Badge
              variant={
                job.status === "failed"
                  ? "destructive"
                  : job.status === "succeeded"
                    ? "secondary"
                    : "outline"
              }
            >
              {STATUS_LABELS[job.status]}
            </Badge>
          </Link>
        </li>
      ))}
    </ul>
  );
}
