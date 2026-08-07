import { ArrowRight } from "lucide-react";

import {
  DEMO_EMAILS,
  DEMO_PERSONAS,
  demoPassword,
} from "@/lib/demo/accounts";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * "Try the live demo" (T076) — the first thing on the login page, above the
 * sign-in form, because for most visitors it is the only thing they want.
 *
 * Two plain HTML forms rather than a client component: they post straight to
 * POST /api/demo/login, so the demo works with JavaScript disabled, on a slow
 * connection, and before any client bundle has loaded. There is nothing here to
 * hydrate.
 *
 * The credentials are printed underneath on purpose. Some people would rather
 * type them, some want to see what account they are about to be handed, and a
 * shared world that rebuilds nightly has nothing to protect.
 *
 * It renders whether or not the world has been seeded. Checking would mean
 * querying as `anon` (which RLS correctly refuses) or reaching for the service
 * role on a public page (which the constitution forbids) — so the check happens
 * where the answer actually is: the login route recognises a failed sign-in
 * against a demo address and sends back "nobody has seeded this deployment
 * yet", which arrives in the error banner above.
 */
export function DemoLoginCard() {
  return (
    <Card className="border-cedar/25 bg-cedar/[0.035]">
      <CardHeader>
        <CardTitle className="font-heading text-lg">
          Try the live demo
        </CardTitle>
        <CardDescription>
          A furnished family home and a two-unit rental: tenants, an extracted
          lease, maintenance history with chat, a year of finances and a
          calendar that is actually full. Nothing to fill in.
        </CardDescription>
      </CardHeader>

      <CardContent className="grid gap-3">
        <form action="/api/demo/login" method="post">
          <input type="hidden" name="persona" value="owner" />
          <Button type="submit" size="lg" className="w-full">
            Open the demo
            <ArrowRight data-icon="inline-end" />
          </Button>
        </form>

        <form
          action="/api/demo/login"
          method="post"
          className="flex justify-center"
        >
          <input type="hidden" name="persona" value="tenant" />
          <Button type="submit" variant="link" size="sm">
            or look at it from the tenant&apos;s side
          </Button>
        </form>

        <div className="mt-1 border-t border-cedar/15 pt-3">
          <p className="text-xs text-muted-foreground">
            Prefer to sign in by hand? These accounts are shared, and everything
            in them is rebuilt nightly.
          </p>
          <dl className="mt-2 grid gap-1 text-xs">
            {DEMO_PERSONAS.map((persona) => (
              <div key={persona} className="flex flex-wrap items-baseline gap-x-2">
                <dt className="w-12 shrink-0 text-muted-foreground capitalize">
                  {persona}
                </dt>
                <dd className="font-mono break-all">
                  {DEMO_EMAILS[persona]}
                  <span className="px-1 text-muted-foreground">·</span>
                  {demoPassword(persona)}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </CardContent>
    </Card>
  );
}
