// The one line at the top of every screen: what can be opened on the left, the title in the middle, where we are (or who we are) on the right.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ClientMsg, RoomView } from '@rpg/shared';
import { LocationBar } from './FreeMap';
import { Icon } from './icons';
import { ThemePicker } from './ThemePicker';

export function TopBar({ title, left, right }: { title: ReactNode; left?: ReactNode; right?: ReactNode }) {
  return (
    <header className={`top-bar ${left ? 'has-left' : ''}`}>
      {left && <div className="top-side">{left}</div>}
      {title}
      <div className="top-side end">{right}</div>
    </header>
  );
}

interface RoomBarProps {
  view: RoomView;
  send: (m: ClientMsg) => void;
  username: string;
  online: boolean;
  /** the DM showed a map this player has not opened yet */
  newMap?: boolean;
  open: (w: 'sheets' | 'world' | 'rules' | 'shop') => void;
  onLeave: () => void;
  onLogout: () => void;
}

/** The top line of an adventure, the same for the DM and the players. */
export function RoomBar({ view, send, username, online, newMap, open, onLeave, onLogout }: RoomBarProps) {
  const isDm = view.you.role === 'dm';
  return (
    <TopBar
      title={
        <h1 className="ellipsis" title={view.name}>
          {view.name}
        </h1>
      }
      left={
        <>
          <Menu view={view} username={username} onLeave={onLeave} onLogout={onLogout} />
          <button onClick={() => open('sheets')}>
            <Icon name="scroll" /> {isDm ? 'Karakterlapok' : 'Karakterlap'}
          </button>
          {(isDm || view.world.maps.length > 0) && (
            <button className={newMap ? 'primary' : ''} title={newMap ? 'A DM új térképet mutat' : undefined} onClick={() => open('world')}>
              <Icon name="map" /> Világtérkép
            </button>
          )}
          <button onClick={() => open('rules')} title="Keresés a szabályokban: állapotok, varázslatok, tárgyak, feat-ek …">
            <Icon name="find" /> Szabályok
          </button>
          {!isDm && view.shop && (
            <button className={view.shop.open ? 'primary' : ''} onClick={() => open('shop')}>
              <Icon name="cart" /> Bolt
            </button>
          )}
        </>
      }
      right={
        <>
          {!online && <span className="chip warn">újracsatlakozás…</span>}
          <LocationBar view={view} send={send} />
        </>
      }
    />
  );
}

/** The players' throws as system notifications while the DM is on another tab (see DiceToasts): the browser has to be asked once. */
function AskNotify() {
  const [asked, setAsked] = useState<NotificationPermission | 'none'>(typeof Notification === 'undefined' ? 'none' : Notification.permission);
  if (asked !== 'default') return null;
  return (
    <button onClick={() => void Notification.requestPermission().then(setAsked)} title="Rendszerértesítés a játékosok dobásairól, ha másik lapon vagy">
      <Icon name="bell" /> Értesítés kérése
    </button>
  );
}

/** What does not belong on the map all the time: the way out, the invitation, who is here, the look, the account. */
function Menu({ view, username, onLeave, onLogout }: Pick<RoomBarProps, 'view' | 'username' | 'onLeave' | 'onLogout'>) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <div className="top-menu" ref={box}>
      <button aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="menu" /> Menü
      </button>
      {open && (
        <div className="top-menu-list">
          <button onClick={onLeave}>
            <Icon name="door" /> Vissza a főoldalra
          </button>
          <button
            onClick={() => {
              navigator.clipboard?.writeText(`${location.origin}/#${view.code}`);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            <Icon name="link" /> {copied ? 'Másolva' : 'Meghívó link'}
          </button>
          <span className="chip code" title="Szoba kód">
            {view.code}
          </span>
          <span className="players">
            {view.players.map((p) => (
              <span key={p.id} className={`chip ${p.online ? 'online' : 'offline'}`}>
                {p.name}
              </span>
            ))}
          </span>
          <ThemePicker />
          {view.you.role === 'dm' && <AskNotify />}
          <button onClick={onLogout}>
            <Icon name="play" /> Kilépés ({username})
          </button>
        </div>
      )}
    </div>
  );
}
