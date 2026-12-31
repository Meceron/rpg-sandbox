import { useCallback, useEffect, useRef, useState } from 'react';
import { modules, type ClientMsg, type RoomView, type ServerMsg } from '@rpg/shared';
import { api, type Session } from './api';
import type { FxBatch } from './mapfx';

export type Status = 'connecting' | 'open' | 'reconnecting' | 'denied';

export function useRoom(session: Session) {
  const [view, setView] = useState<RoomView | null>(null);
  const [fx, setFx] = useState<FxBatch>({ n: 0, list: [] });
  const messages = useRef(0);
  const [status, setStatus] = useState<Status>('connecting');
  const [error, setError] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  // a room seen once is not "denied" later: a long outage keeps retrying (read in the socket's callbacks, so a ref, not the state)
  const seen = useRef(false);

  useEffect(() => {
    let closed = false;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const retry = () => {
      if (closed) return;
      attempts++;
      if (attempts >= 4 && !seen.current) return setStatus('denied');
      setStatus('reconnecting');
      timer = setTimeout(connect, Math.min(5000, 400 * attempts));
    };

    const connect = async () => {
      // the token never goes into a URL: a one-time ticket does
      let ticket: string;
      try {
        ticket = (await api.wsTicket(session.code)).ticket;
      } catch {
        return retry();
      }
      if (closed) return;
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(`${proto}://${location.host}/ws?code=${encodeURIComponent(session.code)}&ticket=${encodeURIComponent(ticket)}`);
      wsRef.current = ws;
      ws.onopen = () => {
        attempts = 0;
        setStatus('open');
      };
      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data) as ServerMsg;
        if (msg.type === 'state') {
          seen.current = true;
          setView(msg.view);
          setFx({ n: ++messages.current, list: msg.fx ?? [] });
        } else if (msg.type === 'system')
          for (const m of msg.modules) modules.register(m); // the state that follows is drawn with them
        else setError(msg.message);
      };
      ws.onclose = retry;
    };
    void connect();
    return () => {
      closed = true;
      clearTimeout(timer);
      wsRef.current?.close();
    };
  }, [session.code, session.token]);

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 4000);
    return () => clearTimeout(t);
  }, [error]);

  const send = useCallback((msg: ClientMsg) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    else setError('Nincs kapcsolat a szerverrel.');
  }, []);

  return { view, fx, status, error, send };
}
