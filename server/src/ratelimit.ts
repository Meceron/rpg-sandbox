// Rate limits: a token bucket per key (an IP, a user, a connection). A bucket holds up to `burst` tokens and gets
// `refillPerSec` back every second; a request takes one (or `cost`) and is refused when there is not enough.
import type express from 'express';

export class RateLimiter {
  private buckets = new Map<string, { tokens: number; at: number }>();

  constructor(
    private burst: number,
    private refillPerSec: number,
    private now: () => number = Date.now,
  ) {}

  /** Take `cost` tokens for the key; false = refused (nothing is taken). */
  take(key: string, cost = 1): boolean {
    const t = this.now();
    const b = this.buckets.get(key) ?? { tokens: this.burst, at: t };
    b.tokens = Math.min(this.burst, b.tokens + ((t - b.at) / 1000) * this.refillPerSec);
    b.at = t;
    const ok = b.tokens >= cost;
    if (ok) b.tokens -= cost;
    this.buckets.set(key, b);
    if (this.buckets.size > 20000) this.sweep(); // a flood of keys must not grow the map without end
    return ok;
  }

  /** Forget the buckets that are full again (they behave like new ones). */
  sweep(): void {
    const t = this.now();
    for (const [k, b] of this.buckets) if (b.tokens + ((t - b.at) / 1000) * this.refillPerSec >= this.burst) this.buckets.delete(k);
  }

  size(): number {
    return this.buckets.size;
  }
}

/** Express middleware: 429 when the caller (by `keyOf`, the client IP by default) is over the limit. */
export function limit(limiter: RateLimiter, keyOf: (req: express.Request) => string = (req) => req.ip ?? 'unknown'): express.RequestHandler {
  return (req, res, next) => {
    if (limiter.take(keyOf(req))) return next();
    res.setHeader('Retry-After', '30');
    res.status(429).json({ error: 'Túl sok kérés, várj egy kicsit.' });
  };
}

/**
 * Security headers for every response. The content security policy lets the app run its own scripts only (plus the WASM
 * the 3D dice need), so an injected script cannot run or send the session token anywhere. The tokens also ride in URLs
 * (image links, the WebSocket), hence no Referer at all.
 */
export function securityHeaders(): express.RequestHandler {
  const csp = [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' ws: wss: blob: data:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join('; ');
  return (req, res, next) => {
    res.setHeader('Content-Security-Policy', csp);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=15552000'); // only over HTTPS (behind a proxy: see TRUST_PROXY)
    next();
  };
}
