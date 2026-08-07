/**
 * The demo banner (T076) — one line, in both shells, whenever a demo account is
 * signed in.
 *
 * It has to be persistent, because the single most confusing thing a demo can
 * do is let someone forget they are in one and wonder why their edits vanished
 * overnight. It also has to be unobtrusive, because the point of the demo is to
 * show the product, not the scaffolding — so it is a 32px brass strip that
 * sticks above the header rather than a dismissible dialog or a coloured page
 * chrome that would change what the app looks like.
 *
 * `role="status"` rather than `alert`: this is ambient context, not something
 * that just happened, and a screen reader should not interrupt for it.
 */
import { DEMO_BANNER_TEXT } from "@/lib/demo/accounts";

export function DemoBanner() {
  return (
    <div
      role="status"
      className="sticky top-0 z-40 flex h-8 items-center justify-center gap-2 border-b border-brass/35 bg-brass/12 px-4 text-xs font-medium text-espresso/80 backdrop-blur"
    >
      <span
        aria-hidden="true"
        className="size-1.5 shrink-0 rounded-full bg-brass"
      />
      <span>{DEMO_BANNER_TEXT}</span>
      <span className="hidden text-espresso/55 sm:inline">
        · change anything you like
      </span>
    </div>
  );
}
