/**
 * Web Push, browser side (T063) — permission, subscription, and the round trip
 * that stores the endpoint.
 *
 * A subscription belongs to a *device*, not to an account: the same person on a
 * phone and a laptop has two of them, and turning notifications off on one must
 * leave the other alone. That is why every function here is about "this
 * browser" and why the endpoint — which is the subscription's identity, and is
 * globally unique in the table (0008) — is what the server keys on.
 *
 * Nothing here throws for a reason a user can do something about. Permission
 * denied, no service worker, no VAPID key configured: all of them come back as
 * a `{ ok: false, reason }` the settings card turns into a sentence, because
 * "notifications on this device" is a nicety and never a blocker.
 */

export type PushSupport =
  | "supported"
  | "unsupported"
  | "insecure"
  | "not-configured";

export interface PushResult {
  ok: boolean;
  /** A sentence safe to render verbatim. */
  reason?: string;
}

/**
 * Can this browser do Web Push at all?
 *
 * `insecure` is its own answer because it is the one a developer hits: service
 * workers require a secure context, and `http://localhost` counts but a LAN IP
 * does not (`next dev --experimental-https` is the fix).
 */
export function pushSupport(vapidPublicKey: string | null): PushSupport {
  if (typeof window === "undefined") return "unsupported";
  if (!vapidPublicKey) return "not-configured";
  if (!window.isSecureContext) return "insecure";
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    return "unsupported";
  }
  return "supported";
}

/**
 * iOS only delivers Web Push to a site that has been added to the home screen
 * (16.4+), and in a plain Safari tab `PushManager` exists but subscribing
 * fails. Telling somebody that up front is kinder than letting them tap a
 * button that cannot work.
 */
export function needsHomeScreenInstall(): boolean {
  if (typeof window === "undefined") return false;
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
  if (!ios) return false;
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    // Safari's own flag, which predates the media query.
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return !standalone;
}

/**
 * VAPID keys travel as base64url; `applicationServerKey` wants raw bytes.
 *
 * Typed as `ArrayBuffer` rather than `Uint8Array` on purpose: the DOM types
 * narrow `BufferSource` to buffers that are definitely not shared, and a bare
 * `Uint8Array` is generic over `ArrayBufferLike`.
 */
function urlBase64ToBuffer(base64: string): ArrayBuffer {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const normalized = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(normalized);
  const buffer = new ArrayBuffer(raw.length);
  const bytes = new Uint8Array(buffer);
  for (let index = 0; index < raw.length; index += 1) {
    bytes[index] = raw.charCodeAt(index);
  }
  return buffer;
}

/**
 * Register public/sw.js and hand back its registration.
 *
 * `updateViaCache: "none"` so the browser always revalidates the worker script:
 * a cached service worker is one that keeps opening last month's links.
 */
async function registration(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register("/sw.js", {
    scope: "/",
    updateViaCache: "none",
  });
  return await navigator.serviceWorker.ready;
}

/**
 * The subscription this browser already holds, or null. Asks the browser
 * rather than the server: the device is the authority on whether it is
 * subscribed, and a row left behind by a cleared browser profile would
 * otherwise show a switch that is already on.
 */
export async function currentSubscription(): Promise<PushSubscription | null> {
  if (typeof window === "undefined") return null;
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return null;
  try {
    const ready = await registration();
    return await ready.pushManager.getSubscription();
  } catch {
    return null;
  }
}

/**
 * Ask for permission, subscribe, and store the endpoint.
 *
 * Ordering matters: permission first, because `pushManager.subscribe` will
 * prompt anyway and a rejected prompt inside the subscribe call is harder to
 * report; and the POST last, because a subscription the server never heard
 * about is a device that will never be pushed to.
 */
export async function enablePush(
  vapidPublicKey: string | null,
): Promise<PushResult> {
  const support = pushSupport(vapidPublicKey);
  if (support === "not-configured") {
    return { ok: false, reason: "Push is not configured on this deployment." };
  }
  if (support === "insecure") {
    return {
      ok: false,
      reason: "Notifications need a secure (https) connection.",
    };
  }
  if (support !== "supported") {
    return {
      ok: false,
      reason: needsHomeScreenInstall()
        ? "On iPhone, add HomeOS to your home screen first — Safari only delivers notifications to an installed app."
        : "This browser cannot show notifications.",
    };
  }

  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      return {
        ok: false,
        reason:
          permission === "denied"
            ? "Notifications are blocked for this site. Allow them in your browser settings, then try again."
            : "Notifications were not enabled.",
      };
    }

    const ready = await registration();
    const existing = await ready.pushManager.getSubscription();
    const subscription =
      existing ??
      (await ready.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToBuffer(vapidPublicKey!),
      }));

    const stored = await postSubscription(subscription);
    if (!stored) {
      return { ok: false, reason: "This device could not be registered." };
    }
    return { ok: true };
  } catch (cause) {
    return {
      ok: false,
      reason:
        needsHomeScreenInstall()
          ? "On iPhone, add HomeOS to your home screen first — Safari only delivers notifications to an installed app."
          : cause instanceof Error
            ? cause.message
            : "Notifications could not be enabled.",
    };
  }
}

/**
 * Stop pushing to this device: unsubscribe locally AND delete the row, in that
 * order. The reverse order leaves a live endpoint the server has forgotten
 * about, which is a banner nobody can turn off.
 */
export async function disablePush(): Promise<PushResult> {
  try {
    const ready = await registration();
    const subscription = await ready.pushManager.getSubscription();
    if (!subscription) return { ok: true };

    const endpoint = subscription.endpoint;
    await subscription.unsubscribe();
    await fetch("/api/push/subscribe", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint }),
    });
    return { ok: true };
  } catch (cause) {
    return {
      ok: false,
      reason:
        cause instanceof Error
          ? cause.message
          : "Notifications could not be turned off.",
    };
  }
}

async function postSubscription(
  subscription: PushSubscription,
): Promise<boolean> {
  // `toJSON()` is what carries the two encryption keys; the object itself has
  // no enumerable properties.
  const json = subscription.toJSON();
  const response = await fetch("/api/push/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      endpoint: json.endpoint,
      keys: json.keys,
      userAgent: navigator.userAgent,
    }),
  });
  return response.ok;
}
