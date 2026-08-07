"use client";
/**
 * One extracted field, ready to be checked (T046, FR-011).
 *
 * Three things, always, because a number on its own is just an assertion:
 * the value (editable), how sure the reader was, and the page-anchored quote
 * it came from. An owner accepts a rent figure because they can read the
 * sentence it came out of — "p. 1" and the words are the whole point.
 *
 * A blank or low-confidence field is drawn differently and says so, so the
 * work a human still has to do is obvious at a glance rather than hidden in a
 * grid of confident-looking inputs.
 */
import { CircleAlert, Quote } from "lucide-react";

import { CONFIDENCE_LABELS, type ReviewField } from "@/lib/ai/review";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const CONFIDENCE_CLASS = {
  high: "text-cedar",
  medium: "text-brass",
  low: "text-destructive",
} as const;

const inputProps = {
  money: { inputMode: "decimal" as const, placeholder: "0.00" },
  number: { type: "number", inputMode: "numeric" as const, min: 0, step: 1 },
  date: { type: "date" },
  text: { maxLength: 240 },
};

export function CitedField({ field }: { field: ReviewField }) {
  const id = `extracted-${field.name}`;

  return (
    <div
      className={cn(
        "grid gap-1.5 rounded-lg border px-3 py-2.5",
        field.needsAttention
          ? "border-dashed border-brass/60 bg-brass/5"
          : "border-border",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        {field.kind === "checkbox" ? (
          <Label className="font-normal">
            <input
              type="checkbox"
              name={field.name}
              defaultChecked={field.value === "on"}
              className="accent-cedar"
            />
            {field.label}
          </Label>
        ) : (
          <Label htmlFor={id}>{field.label}</Label>
        )}
        <span
          className={cn(
            "text-xs font-medium",
            field.needsAttention
              ? "text-brass"
              : CONFIDENCE_CLASS[field.confidence],
          )}
        >
          {field.needsAttention && field.value === ""
            ? "Not found — fill this in"
            : CONFIDENCE_LABELS[field.confidence]}
        </span>
      </div>

      {field.kind === "checkbox" ? null : field.kind === "textarea" ? (
        <textarea
          id={id}
          name={field.name}
          rows={3}
          maxLength={2000}
          defaultValue={field.value}
          className="w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
        />
      ) : (
        <Input
          id={id}
          name={field.name}
          defaultValue={field.value}
          {...inputProps[field.kind]}
        />
      )}

      {field.hint ? (
        <p className="text-xs text-muted-foreground">{field.hint}</p>
      ) : null}

      {field.citation ? (
        <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
          <Quote className="mt-0.5 size-3 shrink-0" />
          <span>
            <span className="font-medium tabular-nums">
              p.&nbsp;{field.citation.page}
            </span>{" "}
            &ldquo;{field.citation.quote}&rdquo;
          </span>
        </p>
      ) : (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <CircleAlert className="size-3 shrink-0" />
          No quote — the reader could not point at anything for this.
        </p>
      )}
    </div>
  );
}
