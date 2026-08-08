/**
 * In-memory request throttle (T087) — shared by POST /api/demo/login and the
 * three AI routes.
 *
 * WHAT THIS IS, SAID PLAINLY. One `Map` in one process. On serverless that
 * means per-instance and best-effort: it throttles a burst that happens to
 * land on one warm lambda, not a distributed flood spread across many, and it
 * forgets everything when the instance is recycled. There is no Redis, no
 * Upstash, no durable counter — the free-tier discipline the constitution asks
 * for buys a throttle that is honest about its limits instead of a bill.
 *
 * WHAT IT DOES PROTECT AGAINST: a runaway client loop, a stuck retry, a
 * curious visitor holding down a button, an idle script pointed at the demo.
 * Those are the realistic ways this app burns model spend or hammers Supabase
 * Auth, and they all come from one caller in one place.
 *
 * WHAT IT DOES NOT PROTECT AGAINST: a distributed attack, a determined
 * attacker rotating IPs or accounts, or anything that needs a guarantee rather
 * than a speed bump. It is also not an authorization check — RLS is the
 * security boundary (Constitution P1), and nothing here is load-bearing for
 * who may read what.
 *
 * IDENTITY. The AI routes key on `user.id`, taken from the session AFTER their
 * `auth.getUser()` guard. A user id cannot be spoofed by a header and does not
 * move when the caller changes network, which makes it a far better bucket key
 * than an IP; the routes have it in hand already. `callerIp()` exists for the
 * one route that runs before anybody is signed in — the demo sign-in — where
 * an IP is all there is, forwarded headers and all.
 *
 * BUCKETS. Keys are namespaced `${bucket}:${identity}` so the four call sites
 * hold four independent windows. Without that, asking the assistant a question
 * would eat the allowance for reading a document, which is neither intended
 * nor explicable to the person it happens to.
 */

/** One throttled call site: a namespace, a caller, and the window shape. */
export interface RateLimitOptions {
  /** Namespace, e.g. "ai:chat" — keeps call sites from sharing a window. */
  bucket: string;
  /** The caller within that namespace: a user id, or an IP before sign-in. */
  key: string;
  /** Sliding window length in milliseconds. */
  windowMs: number;
  /** How many requests are allowed inside one window. The next one is refused. */
  max: number;
}

export interface RateLimitResult {
  /** True when this request is over the limit and should be refused. */
  limited: boolean;
  /**
   * Seconds until the window has room again — what belongs in `Retry-After`.
   * Zero when `limited` is false, and never less than one second when it is
   * true (a `Retry-After: 0` reads as "immediately", which is a lie).
   */
  retryAfterSeconds: number;
}

/** `${bucket}:${key}` → the timestamps of that caller's recent requests. */
const hits = new Map<string, number[]>();

/**
 * Above this many tracked callers, sweep the expired ones on the way past.
 * Cheap, opportunistic, and enough to stop a long-lived instance from
 * accumulating keys forever.
 */
const SWEEP_THRESHOLD = 500;

/**
 * Record one request and say whether it is over the limit.
 *
 * The window slides: stamps older than `windowMs` fall out of the count. The
 * current request is recorded whether or not it is refused, so a caller who
 * keeps hammering keeps their window full — the throttle does not reward
 * ignoring it.
 *
 * `now` is injectable so tests do not have to sleep.
 */
export function rateLimit(
  { bucket, key, windowMs, max }: RateLimitOptions,
  now: number = Date.now(),
): RateLimitResult {
  const mapKey = `${bucket}:${key}`;
  const recent = (hits.get(mapKey) ?? []).filter(
    (stamp) => now - stamp < windowMs,
  );
  recent.push(now);
  hits.set(mapKey, recent);

  if (hits.size > SWEEP_THRESHOLD) {
    for (const [tracked, stamps] of hits) {
      if (stamps.every((stamp) => now - stamp >= windowMs)) hits.delete(tracked);
    }
  }

  if (recent.length <= max) {
    return { limited: false, retryAfterSeconds: 0 };
  }

  // Room appears when the oldest stamp in the window expires.
  const oldest = recent[0];
  const waitMs = windowMs - (now - oldest);
  return {
    limited: true,
    retryAfterSeconds: Math.max(1, Math.ceil(waitMs / 1000)),
  };
}

/**
 * Best-available caller IP for a request that has no session yet.
 *
 * `x-forwarded-for` is a client-supplied header everywhere except behind a
 * proxy that overwrites it — which is what Vercel does, so the first entry is
 * trustworthy in production and merely unhelpful anywhere else. Spoofable
 * input is acceptable precisely because nothing security-critical hangs off
 * this: it decides how fast a public demo button may be pressed.
 */
export function callerIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return request.headers.get("x-real-ip") ?? "unknown";
}

/** Test seam — drops every tracked window. Not used by application code. */
export function resetRateLimits(): void {
  hits.clear();
}
