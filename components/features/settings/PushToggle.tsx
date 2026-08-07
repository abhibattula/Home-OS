"use client";
/**
 * "Notifications on this device" (T063).
 *
 * A push subscription belongs to a browser, not to an account, so this switch
 * is about the machine you are looking at — which is exactly what the copy has
 * to say, or somebody turns it on at their desk and wonders why their phone is
 * silent.
 *
 * The state is read from the browser, not from the server. `push_subscriptions`
 * can hold a row for a profile that has since been cleared, and the device is
 * the only honest authority on whether it is subscribed. That read happens in a
 * `useEffect` on mount because there is no other place to ask a browser API —
 * and it sets state from an *event* (the promise resolving), not synchronously
 * during the effect, which is what `react-hooks/set-state-in-effect` forbids.
 *
 * With no VAPID keys configured the card still renders and says so plainly,
 * rather than showing a switch that silently does nothing.
 */
import * as React from "react";
import { BellRing, Smartphone } from "lucide-react";

import {
  currentSubscription,
  disablePush,
  enablePush,
  needsHomeScreenInstall,
  pushSupport,
} from "@/lib/push/client";
import { Button } from "@/components/ui/button";

type State = "checking" | "on" | "off" | "unavailable";

export function PushToggle({
  vapidPublicKey,
}: {
  /** Passed down from the server so the key never needs a NEXT_PUBLIC_ twin. */
  vapidPublicKey: string | null;
}) {
  const [state, setState] = React.useState<State>("checking");
  const [message, setMessage] = React.useState<string | null>(null);
  const [iosHint, setIosHint] = React.useState(false);
  const [pending, startTransition] = React.useTransition();

  React.useEffect(() => {
    let cancelled = false;

    // Everything is decided inside the promise callback, never in the effect
    // body: `currentSubscription()` resolves in a microtask at the earliest, so
    // no state is set synchronously while the effect is running.
    void currentSubscription().then((subscription) => {
      if (cancelled) return;

      setIosHint(needsHomeScreenInstall());

      const support = pushSupport(vapidPublicKey);
      if (support !== "supported") {
        setState("unavailable");
        setMessage(
          support === "not-configured"
            ? "Push notifications are not configured on this deployment — email reminders still arrive."
            : support === "insecure"
              ? "Notifications need a secure (https) connection."
              : "This browser cannot show notifications.",
        );
        return;
      }

      setState(subscription ? "on" : "off");
    });

    return () => {
      cancelled = true;
    };
  }, [vapidPublicKey]);

  function onEnable() {
    startTransition(async () => {
      const result = await enablePush(vapidPublicKey);
      setState(result.ok ? "on" : "off");
      setMessage(result.ok ? "Notifications are on for this device." : (result.reason ?? null));
    });
  }

  function onDisable() {
    startTransition(async () => {
      const result = await disablePush();
      setState(result.ok ? "off" : "on");
      setMessage(
        result.ok
          ? "Notifications are off for this device."
          : (result.reason ?? null),
      );
    });
  }

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-3">
        {state === "checking" ? (
          <Button variant="outline" size="sm" disabled>
            Checking…
          </Button>
        ) : state === "on" ? (
          <Button
            variant="outline"
            size="sm"
            onClick={onDisable}
            disabled={pending}
          >
            <BellRing data-icon="inline-start" />
            {pending ? "Turning off…" : "Turn off on this device"}
          </Button>
        ) : state === "off" ? (
          <Button size="sm" onClick={onEnable} disabled={pending}>
            <BellRing data-icon="inline-start" />
            {pending ? "Asking…" : "Turn on for this device"}
          </Button>
        ) : (
          <Button variant="outline" size="sm" disabled>
            <BellRing data-icon="inline-start" />
            Not available here
          </Button>
        )}

        {state === "on" ? (
          <span className="text-xs text-cedar">On for this device</span>
        ) : null}
      </div>

      {message ? (
        <p role="status" className="text-sm text-muted-foreground">
          {message}
        </p>
      ) : null}

      {iosHint ? (
        <p className="flex items-start gap-2 rounded-lg border border-brass/30 bg-brass/5 px-3 py-2 text-xs text-muted-foreground">
          <Smartphone className="mt-0.5 size-3.5 shrink-0 text-brass" />
          <span>
            <strong className="font-medium text-foreground">On iPhone,</strong>{" "}
            add HomeOS to your home screen first — tap Share, then “Add to Home
            Screen”. Safari only delivers notifications to an installed app.
          </span>
        </p>
      ) : null}
    </div>
  );
}
