// A player's screen: the map, over it the frames of their hero, of the target and of the party, the turn order, the minimap and the
// newest page of the journal; under it the console with the log, the numbered action bar and the buttons of the panels.
import { useState, type ReactNode } from 'react';
import { acOf, distance, getRuleset, speedOf, type ClientMsg, type RoomView, type TokenView } from '@rpg/shared';
import type { Session } from './api';
import { JournalPanel } from './Adventure';
import { battleImageUrl } from './BattleTools';
import { toggleDiceWindow, useDiceTable } from './diceTable';
import { Icon, type IconName, type Plate } from './icons';
import { StairsButton } from './Furniture';
import { LightPanel } from './LightPanel';
import { Minimap } from './Minimap';
import { InitiativePanel, LogPanel, TokenPanel, isOwnTurn, mayRollInitiative } from './Panels';
import { HpBar, PartyFrames, TokenFace } from './Party';
import { Command, Drawer, TurnOrder, useTableKey, type ToolPanel } from './RoomParts';
import { rulesUiFor, type Targeting } from './rules';
import { RoomBar } from './TopBar';

type Send = (m: ClientMsg) => void;

interface PlayerRoomProps {
  view: RoomView;
  send: Send;
  session: Session;
  username: string;
  online: boolean;
  /** The battle map or the free map, made by the room screen. */
  map: ReactNode;
  free: boolean;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** The player's hero on the map. */
  ownHero: TokenView | null;
  targeting: Targeting;
  onAct: (tokenId: string, targetId: string) => void;
  newMap: boolean;
  open: (w: 'sheets' | 'world' | 'rules' | 'shop') => void;
  openSheet: (characterId: string) => void;
  onLeave: () => void;
  onLogout: () => void;
}

/** A creature's frame: its picture, name and hit points; `corner` stands at the right end of the name, `children` under the bar. */
function UnitFrame({
  token,
  label,
  level,
  corner,
  onClick,
  children,
}: {
  token: TokenView;
  label: string;
  level?: number;
  corner?: ReactNode;
  onClick: () => void;
  children?: ReactNode;
}) {
  return (
    <section className={`unit-frame ${token.kind}`} aria-label={label}>
      <button className="unit-face" title={`${token.name} kijelölése`} onClick={onClick}>
        <TokenFace token={token} size={76} />
        {level !== undefined && (
          <span className="unit-level" title={`${level}. szint`}>
            {level}
          </span>
        )}
      </button>
      <div className="unit-plate">
        <header>
          <h2 className="ellipsis" title={token.name}>
            {token.name}
          </h2>
          {corner}
        </header>
        <HpBar token={token} />
        {children}
      </div>
    </section>
  );
}

/** The spell slots that are left, a diamond each, by spell level. */
function SlotGems({ max, used }: { max: number[]; used: number[] }) {
  return (
    <div className="slot-gems">
      {max.map((n, i) => {
        const free = Math.max(0, n - (used[i] ?? 0));
        return (
          n > 0 && (
            <span key={i} title={`${i + 1}. szintű varázshelyek: ${free} / ${n}`}>
              {i + 1}.
              {Array.from({ length: n }, (_, k) => (
                <i key={k} className={k < free ? '' : 'used'} />
              ))}
            </span>
          )
        );
      })}
    </div>
  );
}

export function PlayerRoom(p: PlayerRoomProps) {
  const { view, send, session, selectedId, onSelect, ownHero, targeting, free } = p;
  const { battle } = view;
  const ui = rulesUiFor(view.rulesetId);
  const { system } = getRuleset(view.rulesetId); // a system described as data has no AC, and its level (if any) is a field of its sheet
  const { Bar, Alerts, TokenEffects } = ui;
  const dice = useDiceTable();
  const [tool, setTool] = useState<string | null>(null);
  const [empty, setEmpty] = useState<Record<string, boolean>>({});
  const [tallLog, setTallLog] = useState(false);

  const selected = battle.tokens.find((t) => t.id === selectedId) ?? null;
  const target = battle.tokens.find((t) => t.id === targeting.id) ?? null;
  // whose bar and panels these are: a creature of the player's own (the selected one if it is theirs, else their hero)
  const own = selected?.ownerId === view.you.playerId ? selected : ownHero;
  const sheet = view.characters.find((c) => c.id === own?.characterId);
  const looked = selected && selected.id !== own?.id && selected.id !== target?.id ? selected : null;
  const feetTo = (t: TokenView) => (own && own.id !== t.id ? `${distance(own, t) * (battle.feetPerHex ?? 5)} láb` : '');
  const states = (t: TokenView) => {
    const on = getRuleset(view.rulesetId).conditions.filter((c) => t.conditions.includes(c.id));
    return on.length > 0 && <span className="party-conds">{on.map((c) => `${c.icon ?? ''} ${c.name}`.trim()).join(', ')}</span>;
  };

  // Escape closes the drawer (the map's own "click the target" is called off first)
  useTableKey((e) => {
    if (e.key === 'Escape' && !targeting.picking) setTool(null);
  });

  const commands = ui.sidebar.map((_, i) => ui.commands?.[i] ?? { name: `Szabály ${i + 1}`, icon: 'book' as const, plate: 'wood' as const });
  const tools: (ToolPanel & { icon: IconName; plate: Plate })[] = [
    ...ui.sidebar.map((Panel, i) => ({
      id: `rules-${i}`,
      ...commands[i],
      node: <Panel view={view} send={send} session={session} token={own} targeting={targeting} />,
    })),
    { id: 'token', name: 'Állapot', icon: 'shield', plate: 'steel', node: <TokenPanel view={view} send={send} token={selected ?? own} /> },
    {
      id: 'initiative',
      name: 'Sorrend',
      icon: 'hourglass',
      plate: 'stone',
      node: <InitiativePanel view={view} send={send} selectedId={selectedId} onSelect={onSelect} />,
    },
    { id: 'journal', name: 'Útinapló', icon: 'scroll', plate: 'wood', node: <JournalPanel view={view} send={send} /> },
    // the summon picked on the map, if it is theirs; else the hero
    {
      id: 'light',
      name: 'Fény',
      icon: 'flame',
      plate: 'gold',
      node: <LightPanel view={view} send={send} token={selected?.ownerId === view.you.playerId ? selected : own} />,
    },
  ];
  const toggle = (id: string) => setTool((t) => (t === id ? null : id));
  const page = view.journal.at(-1);

  return (
    <>
      <RoomBar view={view} send={send} username={p.username} online={p.online} newMap={p.newMap} open={p.open} onLeave={p.onLeave} onLogout={p.onLogout} />

      <main className="dm-stage pl-stage">
        {p.map}
        <div className="pl-frames">
          {own && (
            <UnitFrame
              token={own}
              label="Saját karakter"
              level={system ? undefined : sheet?.level}
              corner={
                !system &&
                own.ac !== undefined && (
                  <span title={`Sebesség: ${speedOf(own)} láb`}>
                    AC <b>{acOf(own)}</b>
                  </span>
                )
              }
              onClick={() => onSelect(own.id)}
            >
              {own.slotsMax && <SlotGems max={own.slotsMax} used={own.slotsUsed ?? []} />}
              {states(own)}
              {TokenEffects && <TokenEffects view={view} token={own} compact />}
            </UnitFrame>
          )}
          {target && (
            <UnitFrame token={target} label="Célpont" corner={<span>{feetTo(target)}</span>} onClick={() => onSelect(target.id)}>
              {states(target)}
            </UnitFrame>
          )}
          {looked && (
            <UnitFrame
              token={looked}
              label="Kijelölt lény"
              corner={
                <button
                  className="btn-mini"
                  title="Ez legyen a célpont (a térképen: jobb klikk vagy T)"
                  onClick={() => {
                    targeting.setId(looked.id);
                    onSelect(own?.id ?? null); // back to the hero: the next click on the map moves them
                  }}
                >
                  Célpont
                </button>
              }
              onClick={() => onSelect(own?.id ?? null)}
            >
              {states(looked)}
            </UnitFrame>
          )}
          <PartyFrames view={view} selectedId={selectedId} onSelect={onSelect} without={own?.id} />
        </div>
        <div className="stage-top">
          {!free && <TurnOrder view={view} selectedId={selectedId} onSelect={onSelect} />}
          {Alerts && <Alerts view={view} send={send} onAct={p.onAct} />}
        </div>
        <div className="pl-corner">
          {!free && <Minimap battle={battle} imageUrl={battleImageUrl(session, battle)} selectedId={selectedId} fog />}
          {page && (
            <button className="journal-note" title="Az Útinapló megnyitása" onClick={() => setTool('journal')}>
              <span className="journal-title">Útinapló</span>
              <b className="ellipsis">{page.title}</b>
              <span className="journal-text">{page.text}</span>
            </button>
          )}
        </div>
        <p className="stage-hint" aria-live="polite">
          {targeting.picking ? 'Kattints a célpontra. (Esc: mégse)' : ''}
        </p>
        <div className="stage-alerts">
          {!free && <StairsButton view={view} send={send} token={own} />}
          {own?.hp !== undefined && ui.tokenAlerts?.map((A, i) => <A key={i} view={view} send={send} token={own} canRoll />)}
        </div>
        <Drawer tools={tools} tool={tool} setTool={setTool} empty={empty} setEmpty={setEmpty} />
      </main>

      <footer className="pl-console">
        <div className={`pl-log ${tallLog ? 'tall' : ''}`}>
          <LogPanel view={view} send={send} />
          <button
            className="log-size btn-mini"
            aria-expanded={tallLog}
            aria-label="Magas napló"
            title={tallLog ? 'Kisebb napló' : 'Nagyobb napló'}
            onClick={() => setTallLog(!tallLog)}
          >
            {tallLog ? '▼' : '▲'}
          </button>
        </div>
        <section className="unit-pane" aria-label="Akciók">
          {Bar && !free ? (
            <Bar view={view} send={send} session={session} token={own} targeting={targeting} />
          ) : (
            <p className="muted">{free ? 'Szabad térkép: itt nincs harc.' : (own?.name ?? 'Nincs karaktered a pályán.')}</p>
          )}
        </section>
        <section className="pl-commands" aria-label="Parancsok">
          <div className="pl-buttons">
            {sheet && <Command name="Karakter" icon="play" plate="gold" title={`${sheet.name} karakterlapja`} onClick={() => p.openSheet(sheet.id)} />}
            <Command name="Kockák" icon="d20" plate="blood" title="Kockák (3D dobás)" on={dice.open} onClick={toggleDiceWindow} />
            {tools.map(
              (t) =>
                // a panel with nothing in it now (a monster's, the turn's out of a fight) has no button
                (!empty[t.id] || tool === t.id) && (
                  <Command key={t.id} name={t.name} icon={t.icon} plate={t.plate} on={tool === t.id} onClick={() => toggle(t.id)} />
                ),
            )}
          </div>
          {isOwnTurn(view) ? (
            <button className="big-button" onClick={() => send({ type: 'nextTurn' })}>
              <Icon name="end" /> Kör vége
            </button>
          ) : (
            mayRollInitiative(view) && (
              <button className="initiative-button" onClick={() => send({ type: 'rollInitiative' })}>
                <Icon name="d20" /> Kezdeményezés dobása
              </button>
            )
          )}
        </section>
      </footer>
    </>
  );
}
