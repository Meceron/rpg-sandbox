import type { RoomView, TokenRider, TokenView } from '@rpg/shared';

/** One active effect on a creature: what it does and until when. */
export interface Effect {
  key: string;
  icon: string;
  name: string;
  what: string;
  until: string;
}

/** The numbers the game applies for a lasting spell (Longstrider, Haste, Shield of Faith, Mage Armor, Barkskin). */
const applied = (r: TokenRider): string =>
  [
    r.speed ? `+${r.speed} láb sebesség` : '',
    r.speedTimes ? `${r.speedTimes}× sebesség` : '',
    r.acBonus ? `+${r.acBonus} AC` : '',
    r.acFloor ? `AC legalább ${r.acFloor}` : '',
    r.acBase ? `AC ${r.acBase}` : '',
  ]
    .filter(Boolean)
    .join(', ');

const riderWhat = (r: TokenRider): string => {
  if (r.note) return applied(r) ? `[${applied(r)}] ${r.note}` : r.note;
  if (r.weaponDie) return `a bunkó / furkósbot kockája ${r.weaponDie}, a varázslóképességgel${r.force ? ', force sebzés is választható' : ''}`;
  const parts = [
    r.strSave === 'adv' ? 'megnagyobbodott: Erő-mentő előnnyel' : r.strSave === 'dis' ? 'összezsugorodott: Erő-mentő hátránnyal' : '',
    r.attackBonus ? `+${r.attackBonus} a támadásra` : '',
    r.dice ? `+${r.dice}${r.type ? ` ${r.type}` : ''} sebzés` : '',
    r.minus ? `−${r.minus} sebzés` : '',
    r.flat ? `+${r.flat} sebzés` : '',
  ].filter(Boolean);
  const hits = r.dice || r.minus || r.flat || r.attackBonus;
  return (
    parts.join(', ') +
    (hits
      ? r.weaponName
        ? ` a(z) ${r.weaponName} találatakor`
        : ` ${r.meleeOnly ? 'közelharci ' : r.strike ? 'fegyveres / pusztakezes ' : r.weaponOnly ? 'fegyveres ' : ''}találatkor`
      : '') +
    (r.within ? ` (${r.within} lábon belül)` : '')
  );
};

/**
 * The buffs and marks on a creature (5e): its concentration, the spells on its hits (Divine Favor, Elemental Weapon, Ebon Might ...), Bless,
 * Hunter's Mark (its own and the one on it), temporary hit points, a rage, a die of inspiration, the Dodge, a Help. `tokens`: the map's
 * creatures, for the names of the casters.
 */
export function effectsOf(t: TokenView, tokens: readonly TokenView[]): Effect[] {
  const nameOf = (id: string) => (id === t.id ? 'te' : (tokens.find((x) => x.id === id)?.name ?? 'a kasztoló'));
  const whileConc = (by: string) => (by === t.id ? 'amíg koncentrálsz' : `amíg ${nameOf(by)} koncentrál`);
  const out: Effect[] = [];
  if (t.wild)
    out.push({
      key: 'wild',
      icon: '🐾',
      name: `Wild Shape: ${t.wild.name}`,
      what: t.wild.edition === '2014' ? 'a lény HP-ja, VÉ-je, sebessége és támadásai' : 'a lény VÉ-je, sebessége és támadásai, ideiglenes HP',
      until: 'visszaalakulásig (bónusz cselekvés) vagy hosszú pihenőig',
    });
  if (t.concentration) out.push({ key: 'conc', icon: '🧠', name: t.concentration, what: 'koncentrál rá', until: 'amíg meg nem szakad (sérüléskor mentő)' });
  for (const r of t.riders ?? [])
    out.push({
      key: `rider-${r.by}-${r.spell}`,
      icon: '✨',
      name: r.spell,
      what: riderWhat(r) + (r.by !== t.id ? ` · ${nameOf(r.by)} varázslata` : ''),
      until: r.rounds ? `még ${r.rounds} kör` : r.concentration ? whileConc(r.by) : 'az időtartam végéig (hosszú pihenő)',
    });
  for (const a of t.auras ?? [])
    out.push({
      key: `aura-${a.key}`,
      icon: '🌟',
      name: a.name,
      what: a.what + (a.by !== t.id ? ` · ${nameOf(a.by)} aurája` : ''),
      until: a.by === t.id ? 'amíg cselekvőképes vagy' : `amíg ${nameOf(a.by)} közelében áll`,
    });
  if (t.smiteReady)
    out.push({
      key: 'smite-ready',
      icon: '✨',
      name: t.smiteReady.spell,
      what: `a következő fegyveres találat viszi (${t.smiteReady.slot}. szintű hely)`,
      until: 'amíg koncentrál, vagy amíg talál',
    });
  if (t.burning)
    out.push({
      key: 'burn',
      icon: '🔥',
      name: t.burning.spell,
      what: `ég: köre elején ${t.burning.dice} ${t.burning.type}, ${t.burning.ability.toUpperCase()}-mentő (DC ${t.burning.dc}) oltja el`,
      until: t.burning.concentration ? whileConc(t.burning.by) : t.burning.rounds ? `legfeljebb még ${t.burning.rounds} kör` : 'amíg el nem oltják',
    });
  if (t.blessed) out.push({ key: 'bless', icon: '🙏', name: t.blessed.spell, what: '+1d4 a támadásra és a mentőkre', until: whileConc(t.blessed.by) });
  if (t.heroism)
    out.push({
      key: 'heroism',
      icon: '🦁',
      name: t.heroism.spell,
      what: `nem lehet megfélemlíteni, köre elején ${t.heroism.hp} ideiglenes HP`,
      until: whileConc(t.heroism.by),
    });
  if (t.mark) {
    const on = tokens.find((x) => x.id === t.mark!.targetId);
    out.push({
      key: 'mark',
      icon: '🎯',
      name: t.mark.spell,
      what: `${on ? on.name : 'eltűnt lény'} megjelölve: ${t.mark.weaponOnly ? 'fegyveres ' : ''}találat +${t.mark.dice}${t.mark.type ? ` ${t.mark.type}` : ''}`,
      until: whileConc(t.id),
    });
  }
  for (const o of tokens)
    if (o.id !== t.id && o.mark?.targetId === t.id)
      out.push({
        key: `marked-${o.id}`,
        icon: '🎯',
        name: o.mark.spell,
        what: `${o.name} megjelölte: +${o.mark.dice} sebzést kap tőle`,
        until: `amíg ${o.name} koncentrál`,
      });
  if (t.tempHp)
    out.push({ key: 'temp', icon: '🛡', name: 'Ideiglenes HP', what: `+${t.tempHp} (a sebzés előbb ezt viszi)`, until: 'elfogyásig vagy hosszú pihenőig' });
  if (t.ward)
    out.push({
      key: 'ward',
      icon: '🔷',
      name: 'Arcane Ward',
      what: `${t.ward.hp}/${t.ward.max} HP (a sebzés előbb ezt viszi; abjurációs varázslat tölti)`,
      until: 'hosszú pihenőig',
    });
  if (t.destructive)
    out.push({
      key: 'wrath',
      icon: '⚡',
      name: 'Destructive Wrath',
      what: 'a következő villám- vagy mennydörgés-sebzése a legnagyobb',
      until: 'felhasználásig',
    });
  if (t.tides) out.push({ key: 'tides', icon: '🎲', name: 'Tides of Chaos', what: 'előny a következő d20-dobására', until: 'felhasználásig' });
  if (t.portent?.length) out.push({ key: 'portent', icon: '🔮', name: 'Portent', what: `d20-ak: ${t.portent.join(', ')}`, until: 'hosszú pihenőig' });
  if (t.bastion)
    out.push({
      key: 'bastion',
      icon: '⚖',
      name: 'Bastion of Law',
      what: `${t.bastion.dice}d8 jön le a rá mért sebzésből`,
      until: 'elfogyásig vagy hosszú pihenőig',
    });
  if (t.duplicate)
    out.push({
      key: 'duplicate',
      icon: '🎭',
      name: 'Invoke Duplicity',
      what: 'az illúziója mellett előnnyel támad',
      until: `még ${t.duplicate.rounds} kör`,
    });
  if (t.quiver)
    out.push({
      key: 'quiver',
      icon: '🖐',
      name: 'Quivering Palm',
      what: `rezgés ${tokens.find((x) => x.id === t.quiver)?.name ?? 'egy lény'} testében`,
      until: 'amíg ki nem oldja',
    });
  if (t.raging)
    out.push({ key: 'rage', icon: '😡', name: 'Düh', what: 'ellenállás a fizikai sebzésre, sebzésbónusz', until: 'a harc végéig, vagy ha véget veted' });
  if (t.inspiration)
    out.push({ key: 'insp', icon: '🎶', name: 'Inspirációs kocka', what: `d${t.inspiration} egy dobáshoz`, until: 'felhasználásig vagy a harc végéig' });
  if (t.dodging) out.push({ key: 'dodge', icon: '🛡', name: 'Kitérés', what: 'a támadások hátránnyal mennek rá', until: 'a következő köröd elejéig' });
  if (t.helpedBy)
    out.push({ key: 'help', icon: '🤝', name: 'Segítség', what: 'a következő támadása előnnyel megy', until: `${nameOf(t.helpedBy)} következő köréig` });
  return out;
}

/**
 * The active effects of a creature. `compact`: one short line of icons and names (the party card; the details in the tooltip); otherwise
 * one line per effect with what it does and until when (the token panel, the sheet).
 */
export function EffectList({ view, token, compact }: { view: RoomView; token: TokenView; compact?: boolean }) {
  const list = effectsOf(token, view.battle.tokens);
  if (!list.length) return null;
  if (compact)
    return (
      <div className="small effect-chips">
        {list.map((e) => (
          <span key={e.key} className="effect-chip" title={`${e.name}: ${e.what} – ${e.until}`}>
            {e.icon} {e.name}
          </span>
        ))}
      </div>
    );
  return (
    <ul className="effect-list small">
      {list.map((e) => (
        <li key={e.key}>
          {e.icon} <b>{e.name}</b>: {e.what} <span className="muted">· {e.until}</span>
        </li>
      ))}
    </ul>
  );
}
