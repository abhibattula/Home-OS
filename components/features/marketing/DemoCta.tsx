import Link from "next/link";
import { ArrowRight } from "lucide-react";

/**
 * The landing page's two calls to action (T079).
 *
 * The demo is a plain HTML form posting to POST /api/demo/login — the same
 * route the login card uses (components/features/demo/DemoLoginCard.tsx), for
 * the same reason: it works with JavaScript disabled, on a cold cache, before
 * a single byte of client bundle has arrived. There is nothing here to
 * hydrate, which is most of why this page is cheap.
 *
 * The buttons are authored rather than borrowed from components/ui/button:
 * the app's button tops out at 36px tall, which is right for a dense dashboard
 * row and wrong for the primary action of a landing page on a phone. These are
 * 48px, which is a thumb.
 */

const BASE =
  "inline-flex h-12 items-center justify-center gap-2 rounded-lg px-6 " +
  "text-[0.95rem] font-medium tracking-[-0.01em] transition-colors duration-150 " +
  "motion-safe:transition-all active:translate-y-px";

const STYLES = {
  onPlaster: {
    primary: `${BASE} bg-cedar text-plaster shadow-[0_2px_10px_-4px_rgba(34,27,20,0.5)] hover:bg-[color-mix(in_oklab,var(--color-cedar)_88%,black)]`,
    secondary: `${BASE} border border-espresso/25 bg-plaster text-espresso hover:border-espresso/50 hover:bg-espresso/[0.04]`,
    tertiary:
      "text-sm text-espresso/65 underline decoration-espresso/25 underline-offset-4 transition-colors hover:text-cedar hover:decoration-cedar",
  },
  onCedar: {
    primary: `${BASE} bg-plaster text-cedar hover:bg-brass hover:text-espresso`,
    secondary: `${BASE} border border-plaster/40 text-plaster hover:border-plaster hover:bg-plaster/10`,
    tertiary:
      "text-sm text-plaster/85 underline decoration-plaster/35 underline-offset-4 transition-colors hover:text-brass hover:decoration-brass",
  },
} as const;

export function DemoCta({
  surface = "plaster",
  className,
}: {
  surface?: "plaster" | "cedar";
  className?: string;
}) {
  const s = surface === "cedar" ? STYLES.onCedar : STYLES.onPlaster;

  return (
    <div className={className}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <form action="/api/demo/login" method="post">
          <input type="hidden" name="persona" value="owner" />
          <button type="submit" className={`${s.primary} w-full sm:w-auto`}>
            Try the live demo
            <ArrowRight aria-hidden className="size-4" />
          </button>
        </form>

        <Link href="/signup" className={`${s.secondary} w-full sm:w-auto`}>
          Create an account
        </Link>
      </div>

      <form action="/api/demo/login" method="post" className="mt-4">
        <input type="hidden" name="persona" value="tenant" />
        <button type="submit" className={s.tertiary}>
          or look at it from the tenant&apos;s side
        </button>
      </form>
    </div>
  );
}
