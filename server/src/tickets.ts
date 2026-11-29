// WebSocket tickets: the browser cannot send an Authorization header when it opens a WebSocket, so the session token used to ride in
// the URL (and with it into proxy logs). Now the page asks for a ticket first (an authenticated POST) and puts that in the URL:
// a random value that works once, for one room, for half a minute.
import { randomBytes } from 'node:crypto';

export class Tickets {
  private issued = new Map<string, { userId: string; code: string; expires: number }>();

  constructor(
    private ttlMs = 30_000,
    private now: () => number = Date.now,
  ) {}

  issue(userId: string, code: string): string {
    this.sweep();
    if (this.issued.size > 5000) this.issued.clear(); // a flood of tickets must not grow the map without end
    const ticket = randomBytes(24).toString('hex');
    this.issued.set(ticket, { userId, code, expires: this.now() + this.ttlMs });
    return ticket;
  }

  /** The user a ticket belongs to when it is valid for this room; the ticket is used up either way. */
  redeem(ticket: string | null | undefined, code: string): string | null {
    if (!ticket) return null;
    const t = this.issued.get(ticket);
    this.issued.delete(ticket);
    return t && t.code === code && t.expires >= this.now() ? t.userId : null;
  }

  sweep(): void {
    const n = this.now();
    for (const [k, v] of this.issued) if (v.expires < n) this.issued.delete(k);
  }

  size(): number {
    return this.issued.size;
  }
}
