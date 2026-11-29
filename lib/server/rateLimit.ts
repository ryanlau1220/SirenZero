/**
 * In-memory token-bucket rate limiting for route handlers.
 *
 * State lives in one server instance, so with several Cloud Run instances each enforces its own
 * limit: this is best-effort abuse protection, not a global quota. A shared store (for example
 * Redis) or Cloud Armor is needed for a hard limit across instances.
 */

export interface RateLimitResult {
  allowed: boolean;
  /** Whole seconds until one more request would be allowed; 0 when allowed. */
  retryAfterSeconds: number;
}

export interface RateLimiter {
  check(key: string, now?: number): RateLimitResult;
}

export function createRateLimiter(options: {
  /** Requests allowed in a burst, and per window on average. */
  limit: number;
  windowMs: number;
  /** Oldest keys are evicted beyond this, so memory stays bounded. */
  maxKeys?: number;
}): RateLimiter {
  const { limit, windowMs, maxKeys = 10_000 } = options;
  const refillPerMs = limit / windowMs;
  const buckets = new Map<string, { tokens: number; updated: number }>();

  return {
    check(key, now = Date.now()) {
      const existing = buckets.get(key);
      let tokens = limit;
      if (existing) {
        tokens = Math.min(limit, existing.tokens + (now - existing.updated) * refillPerMs);
        // Re-insert so Map order tracks recency for eviction.
        buckets.delete(key);
      } else if (buckets.size >= maxKeys) {
        buckets.delete(buckets.keys().next().value!);
      }
      const allowed = tokens >= 1;
      if (allowed) tokens -= 1;
      buckets.set(key, { tokens, updated: now });
      return {
        allowed,
        retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((1 - tokens) / refillPerMs / 1000)),
      };
    },
  };
}

/**
 * Client address used as the rate-limit key.
 *
 * Cloud Run appends the caller's address as the last X-Forwarded-For entry; anything before it can
 * be supplied by the caller. `TRUSTED_PROXY_HOPS` (default 1) counts trusted proxies that each
 * append one entry, so the key is the entry that many places from the end. If another proxy or CDN
 * sits in front of Cloud Run, raise it to match, or every user behind that proxy shares one limit.
 */
export function clientKey(headers: Headers, trustedHops = Number(process.env.TRUSTED_PROXY_HOPS) || 1): string {
  const entries = (headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const index = entries.length - Math.max(1, Math.floor(trustedHops));
  return entries[Math.max(0, index)] ?? 'unknown';
}

/**
 * Reads a JSON body, rejecting anything over `maxBytes` before parsing. Returns `undefined` for a
 * body that is too large and throws SyntaxError for invalid JSON.
 */
export async function readJsonBody(req: Request, maxBytes: number): Promise<unknown | undefined> {
  const declared = Number(req.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) return undefined;
  if (!req.body) throw new SyntaxError('Empty body');
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

export function tooManyRequests(retryAfterSeconds: number): Response {
  return Response.json(
    { error: 'Too many requests. Please wait a moment and try again.' },
    { status: 429, headers: { 'Retry-After': String(retryAfterSeconds), 'Cache-Control': 'no-store' } }
  );
}
