import {
  CALENDAR_KIND_COLORS,
  CALENDAR_KIND_LABELS,
  type CalendarKind,
} from "@/lib/utils/calendar";
import { cn } from "@/lib/utils";

/**
 * The kind marker (T060) — a filled dot in the event's colour.
 *
 * Colour is never the only channel: every place this is used sits next to the
 * kind's own label or an event title, so a reader who cannot separate cedar
 * from clay loses nothing. The dot carries its label as a `title` for the
 * hover case and is `aria-hidden` where the text beside it already says it.
 */
export function KindDot({
  kind,
  className,
  labelled = false,
}: {
  kind: CalendarKind;
  className?: string;
  /** True when this dot is the only thing naming the kind. */
  labelled?: boolean;
}) {
  const label = CALENDAR_KIND_LABELS[kind];
  return (
    <span
      className={cn("inline-block size-2 shrink-0 rounded-full", className)}
      style={{ backgroundColor: CALENDAR_KIND_COLORS[kind] }}
      aria-hidden={labelled ? undefined : true}
      aria-label={labelled ? label : undefined}
      title={labelled ? label : undefined}
      role={labelled ? "img" : undefined}
    />
  );
}
