"use client";
/**
 * "Install HomeOS" (T082) — the one affordance a web app has to offer itself.
 *
 * Installing is not a feature, it is a placement: the same app, opened from the
 * home screen in its own window instead of from a tab. So this stays small and
 * says so plainly, and it is the last thing in the file that should ever grow.
 *
 * Two browsers, two entirely different mechanics, and the component has to
 * cover both:
 *
 * - Chrome and Edge decide *for* us. They fire `beforeinstallprompt` only once
 *   the manifest, the service worker and their own engagement heuristics are
 *   all satisfied, and calling `preventDefault()` on it is what buys the right
 *   to raise the browser's own dialog later, from a real click. If the event
 *   never arrives there is nothing to offer and nothing is rendered — an
 *   "Install" button that cannot install is worse than no button.
 * - Safari on iOS has no such event and no API at all. Installation is a manual
 *   act in the Share sheet, so the only honest thing to show an iPhone is the
 *   instruction — worded exactly as `PushToggle` words it, because the two
 *   appear on the same Settings page and disagreeing about how to install the
 *   app would be worse than either of them saying nothing.
 *
 * Already installed (`display-mode: standalone`, or Safari's older
 * `navigator.standalone`) renders nothing anywhere. Nobody needs to be told to
 * install the thing they are looking at.
 *
 * State is decided in an effect and never during it: everything that calls
 * `setMode` is an event handler or a timer callback, which is what
 * `react-hooks/set-state-in-effect` requires and what `PushToggle` already
 * does. Nothing here touches `window` at module scope, so the server renders
 * the same nothing the first client paint does.
 *
 * There is no animation, deliberately. The bar enters after hydration, which is
 * exactly when an animated height would shift the page under someone's thumb;
 * appearing plainly costs nothing and leaves `prefers-reduced-motion` with
 * nothing to override.
 */
import * as React from "react";
import { Download, Share, Smartphone } from "lucide-react";

import { needsHomeScreenInstall } from "@/lib/push/client";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * Not in `lib.dom`, because it is not in any specification — it is a Chromium
 * extension that the other engines declined to implement.
 */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
}

type Mode = "idle" | "prompt" | "ios" | "done";

const DISMISSED_KEY = "homeos:install-dismissed";

/**
 * How long to let Chrome speak before falling back to the iPhone instruction.
 *
 * `beforeinstallprompt` is fired asynchronously after the install criteria are
 * evaluated, so "it has not fired yet" and "it will never fire" are the same
 * observation until some time has passed. iOS Safari never fires it at all,
 * which is what makes the wait a mechanism rather than a guess.
 */
const IOS_FALLBACK_MS = 1_200;

/**
 * The two ways an installed app announces itself. Kept here rather than
 * imported because `lib/push/client.ts` only exports the iPhone half of this
 * test (`needsHomeScreenInstall`, reused below for exactly that) — it has no
 * reason to answer "is this a desktop PWA window", and this component has no
 * reason to re-implement the iOS sniff.
 */
function isInstalled(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** localStorage throws outright in Safari's private mode. Never worth an error. */
function isDismissed(): boolean {
  try {
    return window.localStorage.getItem(DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberDismissal(): void {
  try {
    window.localStorage.setItem(DISMISSED_KEY, "1");
  } catch {
    // Nothing to do, and nothing worth telling anyone about.
  }
}

export function InstallPrompt({
  variant = "bar",
}: {
  /**
   * `bar` is the ambient strip in the dashboard shell: dismissible, and the
   * dismissal sticks. `section` is the Settings card, which is where somebody
   * goes *looking* for this — so it ignores the stored dismissal and carries no
   * dismiss control of its own.
   */
  variant?: "bar" | "section";
}) {
  const [mode, setMode] = React.useState<Mode>("idle");
  const [notice, setNotice] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();
  const deferred = React.useRef<BeforeInstallPromptEvent | null>(null);

  React.useEffect(() => {
    if (isInstalled()) return;

    let cancelled = false;

    function reveal(next: Mode) {
      if (cancelled) return;
      // The bar is the only surface that can be nagging, so it is the only one
      // the dismissal silences.
      if (variant === "bar" && isDismissed()) return;
      setMode(next);
    }

    function onBeforeInstallPrompt(event: Event) {
      // Without this the browser shows its own mini-infobar and the event is
      // spent; with it, the prompt is ours to raise from a click.
      event.preventDefault();
      deferred.current = event as BeforeInstallPromptEvent;
      reveal("prompt");
    }

    function onInstalled() {
      deferred.current = null;
      if (cancelled) return;
      setMode("idle");
    }

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onInstalled);

    const timer = window.setTimeout(() => {
      if (deferred.current !== null) return;
      if (needsHomeScreenInstall()) reveal("ios");
    }, IOS_FALLBACK_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, [variant]);

  function onInstall() {
    const event = deferred.current;
    if (!event) return;
    // A `beforeinstallprompt` event can only be prompted once.
    deferred.current = null;

    startTransition(async () => {
      await event.prompt();
      const { outcome } = await event.userChoice;

      if (outcome === "accepted") {
        // `appinstalled` follows and would do this anyway; doing it here means
        // the bar goes at the moment the dialog does.
        setMode("idle");
        return;
      }
      if (variant === "bar") {
        rememberDismissal();
        setMode("idle");
        return;
      }
      setNotice(
        "Not installed. Your browser will offer it again, or you can install HomeOS from its own menu.",
      );
      setMode("done");
    });
  }

  function onDismiss() {
    rememberDismissal();
    setMode("idle");
  }

  if (variant === "section") {
    if (mode === "idle") return null;

    return (
      <Card>
        <CardHeader>
          <CardTitle>Install</CardTitle>
          <CardDescription>
            HomeOS works in a browser tab. Installed, it opens in its own window
            from your home screen or dock — and on iPhone that is also what lets
            notifications arrive.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          {mode === "prompt" ? (
            <div>
              <Button
                size="sm"
                onClick={onInstall}
                disabled={pending}
                // A 28px control is the right density for this page and the
                // wrong size for a thumb, so the hit area is widened to 44px
                // without changing what anybody sees.
                className="relative before:absolute before:-inset-2 before:content-['']"
              >
                <Download data-icon="inline-start" />
                {pending ? "Asking…" : "Install on this device"}
              </Button>
            </div>
          ) : null}

          {mode === "ios" ? <IosInstructions /> : null}

          {mode === "done" && notice ? (
            <p role="status" className="text-sm text-muted-foreground">
              {notice}
            </p>
          ) : null}
        </CardContent>
      </Card>
    );
  }

  if (mode !== "prompt" && mode !== "ios") return null;

  return (
    <section
      aria-label="Install HomeOS"
      className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border border-brass/30 bg-brass/5 px-4 py-3"
    >
      <p className="flex min-w-[16rem] flex-1 items-start gap-2 text-sm text-muted-foreground">
        {mode === "ios" ? (
          <Share className="mt-0.5 size-4 shrink-0 text-brass" />
        ) : (
          <Smartphone className="mt-0.5 size-4 shrink-0 text-brass" />
        )}
        <span>
          {mode === "ios" ? (
            <>
              <strong className="font-medium text-foreground">
                On iPhone,
              </strong>{" "}
              add HomeOS to your home screen — tap Share, then “Add to Home
              Screen”. It opens in its own window, and Safari only delivers
              notifications to an installed app.
            </>
          ) : (
            <>
              <strong className="font-medium text-foreground">
                Install HomeOS
              </strong>{" "}
              and it opens in its own window from your home screen or dock,
              alongside the rest of your apps.
            </>
          )}
        </span>
      </p>

      <div className="flex items-center gap-4">
        {mode === "prompt" ? (
          <Button
            size="sm"
            onClick={onInstall}
            disabled={pending}
            className="relative before:absolute before:-inset-2 before:content-['']"
          >
            <Download data-icon="inline-start" />
            {pending ? "Asking…" : "Install"}
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          onClick={onDismiss}
          className="relative before:absolute before:-inset-2 before:content-['']"
        >
          Not now
        </Button>
      </div>
    </section>
  );
}

/**
 * The iPhone instruction, worded to agree with `PushToggle`'s — the two sit one
 * card apart on Settings, and two different accounts of the same Share menu is
 * how somebody decides neither is trustworthy.
 */
function IosInstructions() {
  return (
    <p className="flex items-start gap-2 rounded-lg border border-brass/30 bg-brass/5 px-3 py-2 text-xs text-muted-foreground">
      <Share className="mt-0.5 size-3.5 shrink-0 text-brass" />
      <span>
        <strong className="font-medium text-foreground">On iPhone,</strong> add
        HomeOS to your home screen — tap Share, then “Add to Home Screen”.
        Safari has no install button to offer, and it only delivers
        notifications to an installed app.
      </span>
    </p>
  );
}
