import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientMsg, RoomView, ServerMsg } from '@rpg/shared';
import type { Session } from './api';

export type Status = 'connecting' | 'open' | 'reconnecting' | 'denied';

export function useRoom(session: Session) {
  const [view, setView] = useState<RoomView | null>(null);
  const [status, setStatus] = useState<Status>('connecting');
  const [error, setError] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let closed = false;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(
        `${proto}://${location.host}/ws?code=${encodeURIComponent(session.code)}&token=${encodeURIComponent(session.token)}`,
      );
      wsRef.current = ws;
      ws.onopen = () => {
        attempts = 0;
        setStatus('open');
      };
      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data) as ServerMsg;
        if (msg.type === 'state') setView(msg.view);
        else setError(msg.message);
      };
      ws.onclose = () => {
        if (closed) return;
        attempts++;
        if (attempts >= 4 && !view) return setStatus('denied');
        setStatus('reconnecting');
        timer = setTimeout(connect, Math.min(5000, 400 * attempts));
      };
    };
    connect();
    return () => {
      closed = true;
      clearTimeout(timer);
      wsRef.current?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  return { view, status, error, send };
}
