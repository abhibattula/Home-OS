import {
  CircleHelp,
  ListChecks,
  Sparkles,
  TriangleAlert,
  Wrench,
} from "lucide-react";

import { PRIORITY_FOR_URGENCY, TriageResult } from "@/lib/ai/schemas/triage";
import type { Enums, Json } from "@/lib/db";
import { cn } from "@/lib/utils";
import { REQUEST_CATEGORY_LABELS } from "@/lib/validators/maintenance";
import { RetryTriageButton } from "@/components/features/maintenance/RetryTriageButton";
import { TriageDecision } from "@/components/features/maintenance/TriageDecision";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * The AI triage card (T052/T054, FR-015) — what HomeOS made of the report.
 *
 * Everything on it is a suggestion, and it says so: the urgency and category
 * are shown as what the model thought, with the owner's own controls directly
 * underneath. `ai_triage` is parsed through the very schema the model was
 * constrained to, so a payload that has drifted renders as "could not be
 * understood" with a retry rather than as a half-empty card.
 *
 * A tenant sees the same reading without the controls — it tells them their
 * report was understood, which is most of what they wanted to know.
 */

const URGENCY_LABELS: Record<TriageResult["urgency"], string> = {
  emergency: "Emergency",
  high: "High urgency",
  medium: "Medium urgency",
  low: "Low urgency",
};

const URGENCY_STYLES: Record<TriageResult["urgency"], string> = {
  emergency: "border-destructive/40 bg-destructive/10 text-destructive",
  high: "border-brass/50 bg-brass/15 text-espresso dark:text-brass",
  medium: "border-border bg-muted text-foreground",
  low: "border-border bg-transparent text-muted-foreground",
};

function Shell({
  children,
  description,
}: {
  children: React.ReactNode;
  description: string;
}) {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-cedar/10 text-cedar">
            <Sparkles className="size-4" />
          </span>
          <div className="grid gap-1">
            <CardTitle>First read from HomeOS</CardTitle>
            <CardDescription>{description}</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="grid gap-4">{children}</CardContent>
    </Card>
  );
}

export function TriageCard({
  requestId,
  propertyId,
  triage,
  category,
  priority,
  canDecide,
  canRetry,
}: {
  requestId: string;
  propertyId: string;
  /** The `ai_triage` column, exactly as stored. */
  triage: Json | null;
  category: Enums<"request_category">;
  priority: Enums<"priority">;
  /** Owner|manager: the accept-or-override controls. */
  canDecide: boolean;
  /** Who may ask for another read (the reporter, or an owner|manager). */
  canRetry: boolean;
}) {
  if (triage === null) {
    return (
      <Shell description="Nothing read yet. A request is filed and usable whether or not the model ever gets to it.">
        <p className="text-sm text-muted-foreground">
          HomeOS reads every new request for a first assessment — the likely
          cause, how urgent it looks, and what to check first. This one has no
          reading yet.
        </p>
        {canRetry ? (
          <RetryTriageButton requestId={requestId} label="Read this request" />
        ) : null}
      </Shell>
    );
  }

  const parsed = TriageResult.safeParse(triage);
  if (!parsed.success) {
    return (
      <Shell description="The stored reading no longer matches what a triage should look like.">
        <p className="text-sm text-muted-foreground">
          Nothing was lost — the request itself is untouched. Ask for a fresh
          read when you need one.
        </p>
        {canRetry ? <RetryTriageButton requestId={requestId} /> : null}
      </Shell>
    );
  }

  const result = parsed.data;

  return (
    <Shell description="A suggestion, not a decision — correct anything that looks wrong.">
      <div className="flex flex-wrap items-center gap-2">
        <Badge
          variant="outline"
          className={cn(URGENCY_STYLES[result.urgency])}
        >
          {result.urgency === "emergency" ? (
            <TriangleAlert data-icon="inline-start" />
          ) : null}
          {URGENCY_LABELS[result.urgency]}
        </Badge>
        <Badge variant="secondary">
          {REQUEST_CATEGORY_LABELS[result.category]}
        </Badge>
        <Badge variant="outline" className="text-muted-foreground">
          <Wrench data-icon="inline-start" />
          {result.diy_feasible
            ? "Probably fixable without a trade"
            : "Needs a trade"}
        </Badge>
      </div>

      <div className="grid gap-1">
        <p className="text-xs text-muted-foreground">Likely cause</p>
        <p className="text-sm">{result.likely_cause}</p>
      </div>

      {result.suggested_next_steps.length > 0 ? (
        <div className="grid gap-1.5">
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <ListChecks className="size-3.5" />
            Next steps
          </p>
          <ol className="grid gap-1 text-sm">
            {result.suggested_next_steps.map((step, index) => (
              <li key={step} className="flex gap-2">
                <span className="text-muted-foreground tabular-nums">
                  {index + 1}.
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      {result.questions_for_reporter.length > 0 ? (
        <div className="grid gap-1.5">
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <CircleHelp className="size-3.5" />
            Worth asking
          </p>
          <ul className="grid gap-1 text-sm">
            {result.questions_for_reporter.map((question) => (
              <li key={question} className="flex gap-2">
                <span className="text-muted-foreground">·</span>
                <span>{question}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {canDecide ? (
        <div className="border-t border-border pt-4">
          <TriageDecision
            requestId={requestId}
            propertyId={propertyId}
            category={category}
            priority={priority}
            suggestedCategory={result.category}
            suggestedPriority={PRIORITY_FOR_URGENCY[result.urgency]}
          />
        </div>
      ) : null}
    </Shell>
  );
}
