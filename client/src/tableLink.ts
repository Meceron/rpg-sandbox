// A table worked on without a screen: the outline of a new adventure is laid out over the same messages the DM's screen sends.
import type { ClientMsg, RoomView, ServerMsg } from '@rpg/shared';
import { api, type Session } from './api';

export interface TableLink {
  send: (m: ClientMsg) => void;
  /** Wait until the table is like this; what the server refuses (or silence) is an error. */
  until: (done: (view: RoomView) => boolean) => Promise<void>;
  close: () => void;
}

const PATIENCE_MS = 15_000;

export async function openLink(session: Session): Promise<TableLink> {
  const { ticket } = await api.wsTicket(session.code);
  const ws = new WebSocket(
    `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?code=${encodeURIComponent(session.code)}&ticket=${encodeURIComponent(ticket)}`,
  );
  let view: RoomView | null = null;
  let failed: Error | null = null;
  let check = () => {};
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data as string) as ServerMsg;
    if (msg.type === 'state') view = msg.view;
    else if (msg.type === 'error') failed ??= new Error(msg.message);
    check();
  };
  ws.onclose = () => {
    failed ??= new Error('Megszakadt a kapcsolat a szerverrel.');
    check();
  };
  const link: TableLink = {
    send: (m) => ws.send(JSON.stringify(m)),
    until: (done) =>
      new Promise((ok, no) => {
        const end = (settle: () => void) => {
          clearTimeout(timer);
          check = () => {};
          settle();
        };
        const timer = setTimeout(() => end(() => no(new Error('A szerver nem válaszolt.'))), PATIENCE_MS);
        check = () => {
          if (failed) end(() => no(failed));
          else if (view && done(view)) end(ok);
        };
        check();
      }),
    close: () => ws.close(),
  };
  try {
    await link.until(() => true); // the first state
  } catch (e) {
    ws.close();
    throw e;
  }
  return link;
}
