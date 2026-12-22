import {
  featureRecharge,
  type Token,
  distance,
  type Ability,
  rageDamage,
  inspirationDie,
  speedOf,
  normalizeFeatureName,
  slotPointCost,
  featureMax,
  arcaneRecovery,
  martialDie,
  modernMonk,
  type FeatureRule,
} from '@rpg/shared';
import { type Room, type Actor, UserError, publicName, feetPerHex, findToken, addLog, clampInt } from '../room-core';
import { CANNOT_ACT, monsterOf, addHold, attackRng } from './dnd5e';
import { hurt, afterHurt, sentinelDisengage, saveEdge } from './damage5e';
import { saveThen } from './decisions5e';
import { blessDie, saveD20, saveBonusOf, immuneTo, dropRiders } from './zones5e';
import { addCondition, wakeUp, rageEnds, conditionName } from './dying5e';
import { usesLeft, spendUses, hitDiceOf, type Hero } from './features5e';
import { heroForUse, healToken } from './rest5e';
import { casterInfo } from './spells5e';
import { eagle, giveTemp, inState, roll, subclassFeature, treeRage } from './subclass5e';
import { isWildRule, wildChoices, takeForm, isMoon, shedForm } from './wildshape5e';

// ---------- class features ----------
/** Use a class feature (Second Wind, Action Surge, Rage, Lay on Hands, Bardic Inspiration, Arcane Recovery). Everything is checked before anything is spent. */
export function doFeature(room: Room, actor: Actor, payload: unknown): void {
  const { t, hero, p } = heroForUse(room, actor, payload);
  const b = room.battle;
  const strict = actor.role !== 'dm'; // the DM may bend the economy of the turn, never the uses of a feature (a rest gives them back)
  const rule = hero.rules.find((r) => r.key === p.key && !r.auto);
  if (!rule) throw new UserError('Ennek a karakternek nincs ilyen használható képessége.');
  if (t.dead) throw new UserError(`${t.name} halott.`);
  const stuck = t.conditions.find((c) => CANNOT_ACT.includes(c));
  if (strict && stuck && !rule.key.startsWith('indomitable')) throw new UserError(`${t.name} most nem cselekedhet.`);
  const name = publicName(t);
  const level = hero.ctx.level;
  const feet = feetPerHex(room);
  const inCombat = b.combat.active;
  // Wild Shape: leaving the form and the Moon's healing spend no use of it
  if (isWildRule(rule.key) && (p.mode === 'revert' || p.mode === 'heal')) return doInForm(room, actor, t, p);
  const ending = rule.key === 'rage' && !!t.raging; // ending a rage costs nothing
  if (rule.restOnly && inCombat) throw new UserError('Ez csak harcon kívül, pihenőben használható.');
  if (inCombat && (strict || b.combat.turnTokenId === t.id) && !ending && rule.cost !== 'none') {
    // in the hero's own turn the DM is bound too (issue #36)
    if (b.combat.turnTokenId !== t.id) throw new UserError('Nem a te köröd.');
    if (costOf(rule, hero) === 'bonus' && t.bonusUsed) throw new UserError('A bónusz cselekvésedet már elhasználtad.');
    if (costOf(rule, hero) === 'action' && t.actionUsed) throw new UserError('Az akciódat már elhasználtad ebben a körben.');
  }
  const left = usesLeft(t, rule, hero.ctx);
  // Font of Magic with no points left can still turn a slot into points
  if (!ending && left !== null && left <= 0 && !(rule.key === 'font-of-magic' && p.mode !== 'toSlot'))
    throw new UserError(`${rule.names[0]}: nincs több használat (${featureRecharge(rule, hero.ctx) === 'short' ? 'rövid' : 'hosszú'} pihenőig).`);
  // what the use costs in the turn (only once it is certain to happen)
  const settle = (spent: number): void => {
    if (inCombat && !ending) {
      if (costOf(rule, hero) === 'bonus') t.bonusUsed = true;
      else if (costOf(rule, hero) === 'action') {
        t.actionUsed = true;
        delete t.attacksLeft;
      }
    }
    if (!ending && left !== null) spendUses(t, rule, spent);
  };
  const target = (): Token => {
    const o = findToken(room, String(p.targetId ?? ''));
    if (o.dead) throw new UserError(`${o.name} halott.`);
    if (strict && o.id !== t.id && o.hidden) throw new UserError('Nem látod a célpontot.');
    return o;
  };

  switch (rule.key) {
    // Indomitable is armed (or put away): the next failed saving throw is rolled again (indomitable()), the use is spent then
    case 'indomitable':
    case 'indomitable-2014':
      if (t.indomitable) delete t.indomitable;
      else t.indomitable = true;
      addLog(
        room,
        `🛡 ${name} ${t.indomitable ? 'élesíti az Indomitable-t: a következő sikertelen mentőjét újradobja' : 'leveszi az Indomitable élesítését'}.`,
        t.hidden,
      );
      return;
    case 'lucky':
    case 'lucky-2014':
      settle(1);
      addLog(
        room,
        `🍀 ${name} szerencsepontot használ${rule.key === 'lucky' ? ' (előny, vagy hátrány az ellene dobott támadásra)' : ' (még egy d20, a jobbik számít)'}: ${(left ?? 1) - 1} maradt.`,
        t.hidden,
      );
      return;
    case 'turn-undead':
    case 'turn-undead-2014': {
      const dc = hero.d.spellSaveDc ?? 8 + hero.d.proficiency + hero.d.mods.wis;
      const undead = b.tokens.filter(
        (o) =>
          !o.dead &&
          o.hp > 0 &&
          o.kind !== t.kind &&
          !(strict && o.hidden) &&
          distance({ q: t.q, r: t.r }, { q: o.q, r: o.r }) * feet <= 30 &&
          /\bundead\b/i.test(monsterOf(room, o)?.type ?? ''),
      );
      if (!undead.length) throw new UserError('Nincs ellenséges élőholt 30 lábon belül.');
      settle(1);
      addLog(room, `☀️ ${name} élőholtakat űz (Channel Divinity, Bölcsesség-mentő, DC ${dc}):`, t.hidden);
      for (const o of undead) {
        const blessed = blessDie(o);
        const { d20, note } = saveD20(o, 'wis', false, saveEdge(room, o, 'wis', { magic: true, turning: true }));
        saveThen(room, o, 'wis', dc, d20 + saveBonusOf(room, o, 'wis') + blessed.add, (total) => {
          const failed = total < dc;
          if (failed)
            for (const c of ['frightened', 'incapacitated']) {
              if (immuneTo(room, o, c)) continue;
              addCondition(room, o, c);
              (o.conditionTurns ??= {})[c] = 10;
            }
          addLog(
            room,
            `   ↳ ${publicName(o)}: ${d20}${note} → ${total} – ${failed ? 'elűzve (Megrémült, Cselekvésképtelen, 10 kör)' : 'ellenáll'}.`,
            t.hidden || o.hidden,
          );
        });
      }
      return;
    }
    // Preserve Life (Life Domain): 5 × the cleric's level shared among the hurt creatures of the hero's side within 30 feet, the worst hurt
    // first, none healed above half its hit point maximum (not the undead or the constructs)
    case 'preserve-life':
    case 'preserve-life-2014': {
      const near = b.tokens
        .filter(
          (o) =>
            !o.dead &&
            o.kind === t.kind &&
            !(strict && o.hidden) &&
            o.hp < Math.floor(o.maxHp / 2) &&
            distance({ q: t.q, r: t.r }, { q: o.q, r: o.r }) * feet <= 30 &&
            !/\b(undead|construct)\b/i.test(monsterOf(room, o)?.type ?? ''),
        )
        .sort((a, c) => a.hp / a.maxHp - c.hp / c.maxHp);
      if (!near.length) throw new UserError('Nincs 30 lábon belül olyan szövetséges, aki a HP-ja fele alatt van.');
      settle(1);
      let pool = 5 * level;
      const healed: string[] = [];
      for (const o of near) {
        if (pool <= 0) break;
        const give = Math.min(pool, Math.floor(o.maxHp / 2) - o.hp);
        if (give <= 0) continue;
        const before = o.hp;
        o.hp += give;
        pool -= give;
        if (before === 0) wakeUp(room, o);
        healed.push(`${publicName(o)} +${give} (${o.hp}/${o.maxHp})`);
      }
      addLog(room, `💚 ${name}: Channel Divinity – Preserve Life (${5 * level} HP): ${healed.join(', ')}.`, t.hidden);
      return;
    }
    // Intimidating Presence (Berserker): 2024 every enemy in 30 feet, 1 minute with a save at the end of each turn; 2014 one creature until
    // the end of the barbarian's next turn, and a creature that saved is safe from it for a day
    case 'intimidating-presence':
    case 'intimidating-presence-2014': {
      const new24 = rule.key === 'intimidating-presence';
      const dc = 8 + hero.d.proficiency + (new24 ? hero.d.mods.str : hero.d.mods.cha);
      const near = (o: Token) => distance({ q: t.q, r: t.r }, { q: o.q, r: o.r }) * feet <= 30;
      const safeKey = `ip:${t.id}`;
      let who: Token[];
      if (new24) {
        who = b.tokens.filter((o) => !o.dead && o.hp > 0 && o.kind !== t.kind && !(strict && o.hidden) && near(o));
        if (!who.length) throw new UserError('Nincs ellenfél 30 lábon belül.');
      } else {
        const o = target();
        if (o.id === t.id) throw new UserError('Egy másik lényt rémíts meg.');
        if (!near(o)) throw new UserError('A célpont túl messze van (30 láb).');
        if (o.auraSafe?.includes(safeKey)) throw new UserError(`${o.name} 24 óráig ellenáll a fenyegetésednek (sikeresen mentett).`);
        who = [o];
      }
      settle(1);
      addLog(room, `😠 ${name} félelmetes jelenléte (Intimidating Presence, Bölcsesség-mentő, DC ${dc}):`, t.hidden);
      for (const o of who) {
        const blessed = blessDie(o);
        const { d20, note } = saveD20(o, 'wis', false, saveEdge(room, o, 'wis', { conditions: ['frightened'] }));
        saveThen(room, o, 'wis', dc, d20 + saveBonusOf(room, o, 'wis') + blessed.add, (total) => {
          const failed = total < dc;
          const scared = failed && !immuneTo(room, o, 'frightened');
          if (scared) {
            addCondition(room, o, 'frightened');
            (o.conditionTurns ??= {}).frightened = new24 ? 10 : 1;
            if (new24) addHold(o, { by: t.id, spell: 'Intimidating Presence', conditions: ['frightened'], save: { ability: 'wis', dc } });
          }
          if (!failed && !new24) o.auraSafe = [...(o.auraSafe ?? []), safeKey];
          addLog(
            room,
            `   ↳ ${publicName(o)}: ${d20}${note} → ${total} – ${scared ? (new24 ? 'megrémült (1 perc, a körei végén újra ment)' : 'megrémült (a következő köröd végéig)') : failed ? 'nem rémíthető meg' : new24 ? 'ellenáll' : 'ellenáll (24 óráig nem próbálhatod rajta)'}.`,
            t.hidden || o.hidden,
          );
        });
      }
      return;
    }
    // the paladin's oaths (Channel Divinity): Sacred Weapon, Vow of Enmity, Nature's Wrath
    case 'sacred-weapon':
    case 'sacred-weapon-2014': {
      const cha = Math.max(1, hero.d.mods.cha);
      const minutes = rule.key === 'sacred-weapon' ? 10 : 1; // 2024: 10 minutes
      settle(1);
      dropRiders(t, (r) => r.spell === 'Sacred Weapon' && r.by === t.id);
      t.riders = [...(t.riders ?? []), { spell: 'Sacred Weapon', by: t.id, dice: '', type: '', attackBonus: cha, weaponOnly: true, rounds: 10 * minutes }];
      addLog(
        room,
        `✨ ${name} megszenteli a fegyverét (Sacred Weapon): +${cha} a fegyveres támadásaira ${minutes} percig (${10 * minutes} kör), és fényt áraszt.`,
        t.hidden,
      );
      return;
    }
    case 'vow-of-enmity':
    case 'vow-of-enmity-2014': {
      const who = target();
      const reach = rule.key === 'vow-of-enmity' ? 30 : 10;
      if (who.id === t.id) throw new UserError('Egy másik lényre fogadsz bosszút.');
      if (distance({ q: t.q, r: t.r }, { q: who.q, r: who.r }) * feet > reach) throw new UserError(`A célpont túl messze van (${reach} láb).`);
      settle(1);
      t.vow = { targetId: who.id, rounds: 10 };
      addLog(room, `⚔ ${name} bosszút esküszik ${publicName(who)} ellen (Vow of Enmity): 1 percig előnnyel támadja.`, t.hidden || who.hidden);
      return;
    }
    case 'natures-wrath':
    case 'natures-wrath-2014': {
      const reach = rule.key === 'natures-wrath' ? 15 : 10;
      const foes =
        rule.key === 'natures-wrath'
          ? b.tokens.filter(
              (o) => !o.dead && o.hp > 0 && o.kind !== t.kind && !(strict && o.hidden) && distance({ q: t.q, r: t.r }, { q: o.q, r: o.r }) * feet <= reach,
            )
          : [target()];
      if (!foes.length) throw new UserError(`Nincs ellenség ${reach} lábon belül.`);
      for (const o of foes)
        if (o.id === t.id || distance({ q: t.q, r: t.r }, { q: o.q, r: o.r }) * feet > reach) throw new UserError(`A célpont túl messze van (${reach} láb).`);
      const dc = hero.d.spellSaveDc ?? 8 + hero.d.proficiency + hero.d.mods.cha;
      settle(1);
      addLog(room, `🌿 ${name} a természet haragját hívja (Nature's Wrath, DC ${dc}):`, t.hidden);
      for (const o of foes) {
        // the 2014 wording lets the creature pick Strength or Dexterity: the better one
        const ability: Ability = rule.key === 'natures-wrath-2014' && saveBonusOf(room, o, 'dex') > saveBonusOf(room, o, 'str') ? 'dex' : 'str';
        const blessed = blessDie(o);
        const { d20, note } = saveD20(o, ability, false, saveEdge(room, o, ability, { conditions: ['restrained'], magic: true }));
        saveThen(room, o, ability, dc, d20 + saveBonusOf(room, o, ability) + blessed.add, (total) => {
          const failed = total < dc && !immuneTo(room, o, 'restrained');
          if (failed) {
            addCondition(room, o, 'restrained');
            (o.conditionTurns ??= {}).restrained = 10;
            addHold(o, { by: t.id, spell: "Nature's Wrath", conditions: ['restrained'], save: { ability, dc } });
          }
          addLog(
            room,
            `   ↳ ${publicName(o)}: ${ability.toUpperCase()} ${d20}${note} → ${total} – ${failed ? 'Megkötözött (a köre végén újra ment)' : 'kiszabadul'}.`,
            t.hidden || o.hidden,
          );
        });
      }
      return;
    }
    case 'divine-spark': {
      const who = target();
      if (distance({ q: t.q, r: t.r }, { q: who.q, r: who.r }) * feet > 30) throw new UserError('A célpont túl messze van (30 láb).');
      const mode = p.mode === 'radiant' || p.mode === 'necrotic' ? p.mode : 'heal';
      if (mode === 'heal' && who.hp >= who.maxHp) throw new UserError(`${who.name} életereje már tele van.`);
      const n = level >= 18 ? 4 : level >= 13 ? 3 : level >= 7 ? 2 : 1;
      const wis = hero.d.mods.wis;
      const rolls = Array.from({ length: n }, () => 1 + Math.floor(attackRng() * 8));
      const sum = Math.max(0, rolls.reduce((a, r) => a + r, 0) + wis);
      settle(1);
      const W = publicName(who);
      const dice = `${n}d8 [${rolls.join(', ')}] ${wis >= 0 ? '+' : '−'} ${Math.abs(wis)}`;
      if (mode === 'heal') {
        const healed = healToken(room, who, sum);
        addLog(room, `✨ ${name} Divine Sparkja: ${W} ${dice} → +${healed} HP`, t.hidden || who.hidden);
        return;
      }
      const dc = hero.d.spellSaveDc ?? 8 + hero.d.proficiency + wis;
      const blessed = blessDie(who);
      const { d20, note } = saveD20(who, 'con', false, saveEdge(room, who, 'con', { magic: true }));
      saveThen(room, who, 'con', dc, d20 + saveBonusOf(room, who, 'con') + blessed.add, (total) => {
        const ok = total >= dc;
        const dealt = ok ? Math.floor(sum / 2) : sum;
        const h = hurt(who, dealt);
        addLog(
          room,
          `✨ ${name} Divine Sparkja: ${W} ${dice} ${mode} – CON-mentő ${d20}${note} → ${total} (DC ${dc}) ${ok ? 'sikeres, a fele' : 'sikertelen'}: ${dealt} sebzés → ${who.hp}/${who.maxHp} HP`,
          t.hidden || who.hidden,
        );
        afterHurt(room, who, h, dealt, false);
      });
      return;
    }
    case 'wild-shape':
    case 'wild-shape-2014': {
      if (t.hp <= 0) throw new UserError(`${t.name} eszméletlen.`);
      const form = wildChoices(room, hero).find((f) => f.monster.id === p.formId);
      if (!form) throw new UserError('Ezt az alakot most nem veheted fel.');
      if (left !== null && left < form.cost) throw new UserError(`A(z) ${form.monster.name} ${form.cost} használatba kerül, neked ${left} maradt.`);
      settle(form.cost);
      const stats = takeForm(t, form.monster, hero);
      addLog(room, `🐾 ${name} ${form.monster.name} alakot vesz fel: ${stats}.`, t.hidden);
      return;
    }
    case 'second-wind': {
      if (t.hp >= t.maxHp) throw new UserError('Az életerőd már tele van.');
      const d10 = 1 + Math.floor(attackRng() * 10);
      const healed = healToken(room, t, d10 + level);
      settle(1);
      addLog(room, `💚 ${name} Második szele: 1d10 [${d10}] + ${level} → +${healed} HP`, t.hidden);
      return;
    }
    case 'action-surge':
      if (!inCombat) throw new UserError('Az Akciólöket csak harcban használható.');
      if (!t.actionUsed) throw new UserError('Előbb használd el az akciódat: az Akciólöket egy újabbat ad.');
      settle(1);
      delete t.actionUsed;
      delete t.attacksLeft;
      delete t.warMagicUsed;
      if (hero.rules.some((r) => r.key === 'arcane-charge')) t.charge = true;
      addLog(room, `⚡ ${name} Akciólöketet használ: még egy akciója van ebben a körben.`, t.hidden);
      return;
    case 'rage':
      if (t.raging) {
        addLog(room, `😮‍💨 ${name} megnyugszik: a düh véget ért.`, t.hidden);
        rageEnds(room, t);
        return;
      }
      // a rage cannot start in heavy armor (2014 and 2024 alike): an armor put on whose Dex bonus is capped at 0
      if (hero.c.equipment.some((e) => e.kind === 'armor' && e.equipped && e.dexCap === 0))
        throw new UserError(`${t.name} nehéz páncélban nem dühönghet: előbb vegye le a páncélt.`);
      settle(1);
      t.raging = true;
      if (inCombat) t.rageOn = `${b.combat.round}:${b.combat.turnTokenId}`;
      addLog(room, `😡 ${name} dühöngésbe esik: +${rageDamage(level)} közelharci sebzés, a fizikai sebzés fele.`, t.hidden);
      treeRage(room, t, hero);
      if (hero.rules.some((r) => r.key === 'wilds-eagle')) eagle(room, t); // the Wild Heart's Eagle: part of the same bonus action
      // Mindless Rage: no charmed or frightened while the rage lasts (those on the barbarian end)
      if (hero.rules.some((r) => r.key === 'mindless-rage')) {
        t.mindless = true;
        const gone: string[] = t.conditions.filter((c) => c === 'charmed' || c === 'frightened');
        if (gone.length) {
          t.conditions = t.conditions.filter((c) => !gone.includes(c));
          addLog(room, `   🧠 Mindless Rage: ${gone.map((c) => conditionName(room, c)).join(', ')} lekerült ${name}-ról.`, t.hidden);
        }
      }
      return;
    case 'frenzy-2014':
      // chosen as the rage begins (the turn it began in)
      if (!t.raging) throw new UserError('A Frenzy dühöngés közben választható.');
      if (t.frenzy) throw new UserError('Ez a düh már Frenzy.');
      if (inCombat && t.rageOn !== `${b.combat.round}:${b.combat.turnTokenId}`)
        throw new UserError('A Frenzy-t a dühöngés kezdetekor (ugyanabban a körben) választhatod.');
      t.frenzy = true;
      addLog(room, `😡 ${name} tombolni kezd (Frenzy): a düh további köreiben bónusz cselekvésként is támadhat; a düh végén egy kimerültségi szint.`, t.hidden);
      return;
    case 'fast-hands':
      settle(0);
      addLog(room, `🖐 ${name}: Fast Hands – Sleight of Hand, tolvajszerszám vagy tárgyhasználat bónusz cselekvésként.`, t.hidden);
      return;
    case 'lay-on-hands': {
      const who = p.targetId === undefined || p.targetId === '' ? t : target();
      if (who.dead) throw new UserError(`${who.name} halott.`);
      if (distance({ q: t.q, r: t.r }, { q: who.q, r: who.r }) > 1) throw new UserError('Érintésnyire kell lenned a célponttól.');
      if (who.hp >= who.maxHp) throw new UserError(`${who.name} életereje már tele van.`);
      const amount = Math.min(clampInt(p.amount, 1, 9999, 1), left ?? 0, who.maxHp - who.hp);
      const healed = healToken(room, who, amount);
      settle(healed);
      addLog(room, `💚 ${name} gyógyító érintése: ${publicName(who)} +${healed} HP (${Math.max(0, (left ?? 0) - healed)} pont maradt)`, t.hidden || who.hidden);
      return;
    }
    case 'health-funnel': {
      const who = target();
      if (who.summon?.by !== t.id) throw new UserError('A saját idézett lényedet (familiárisodat) válaszd.');
      const dice = hitDiceOf(t, hero);
      if (dice.left <= 0) throw new UserError('Nincs elkölthető életerő-kockád.');
      const n = clampInt(p.amount, 1, dice.left, 1);
      const cha = hero.ctx.mods.cha;
      const rolls = Array.from({ length: n }, () => 1 + Math.floor(attackRng() * dice.die));
      const total = rolls.reduce((s, r) => s + Math.max(0, r + cha), 0);
      settle(1);
      t.hitDiceUsed = (t.hitDiceUsed ?? 0) + n;
      // temporary hit points do not add up: the bigger stays
      const had = who.tempHp ?? 0;
      if (total > had) who.tempHp = total;
      addLog(
        room,
        `🩸 ${name} Health Funnel: ${n}× d${dice.die} [${rolls.join(', ')}] ${cha >= 0 ? '+' : '−'} ${Math.abs(cha)} kockánként = ${total} → ${publicName(who)} ${total > had ? `${total} ideiglenes HP-t kap` : `megtartja a nagyobb ideiglenes HP-ját (${had})`}.`,
        t.hidden || who.hidden,
      );
      return;
    }
    case 'bardic-inspiration': {
      const who = target();
      if (who.id === t.id) throw new UserError('Magadat nem inspirálhatod.');
      if (who.kind !== t.kind) throw new UserError('Szövetségest válassz.');
      if (distance({ q: t.q, r: t.r }, { q: who.q, r: who.r }) * feet > 60) throw new UserError('A célpont túl messze van (60 láb).');
      const die = inspirationDie(level);
      who.inspiration = die;
      who.inspirationFight = hero.rules.some((r) => r.key === 'combat-inspiration') || undefined;
      settle(1);
      addLog(room, `🎶 ${name} inspirálja ${publicName(who)}-t: d${die} inspirációs kocka (egy mellé ment támadást hit-té fordíthat).`, t.hidden || who.hidden);
      return;
    }
    case 'flurry-of-blows':
    case 'patient-defense':
    case 'step-dash':
    case 'step-disengage':
    case 'monk-disengage':
    case 'monk-dash': {
      if (!inCombat) throw new UserError('A ki lépései csak harcban használhatók.');
      const free = rule.key === 'monk-disengage' || rule.key === 'monk-dash';
      // the 2024 Cloak of Shadows: the Flurry costs nothing
      settle(free || (rule.key === 'flurry-of-blows' && inState(t, 'Cloak of Shadows')) ? 0 : 1);
      const modern = modernMonk(hero.d.features);
      const heightened = modern && hero.d.features.some((f) => normalizeFeatureName(f.name) === 'heightened focus');
      const disengage = (how: string) => {
        t.disengaged = true;
        addLog(room, `🛡 ${name} ${how} kitér: a mozgása nem von lehetőségi támadást.`, t.hidden);
        sentinelDisengage(room, t);
      };
      if (rule.key === 'flurry-of-blows') {
        t.flurry = heightened ? 3 : 2;
        addLog(room, `👊 ${name} Ütéssorozatot indít: ${heightened ? 'három' : 'két'} fegyvertelen ütés az akciója nélkül.`, t.hidden);
      } else if (rule.key === 'patient-defense') {
        t.dodging = true;
        addLog(room, `🌀 ${name} türelmesen védekezik: a támadások ellene hátránnyal mennek a következő köréig.`, t.hidden);
        if (modern) disengage('közben');
        if (heightened) {
          const dice = roll(2, martialDie(level, true));
          giveTemp(t, dice[0] + dice[1]);
          addLog(room, `💙 ${name}: Heightened Focus – ${dice[0] + dice[1]} ideiglenes életerő [${dice.join(', ')}].`, t.hidden);
        }
      } else if (rule.key === 'step-dash' || rule.key === 'monk-dash') {
        t.dashes = (t.dashes ?? 0) + 1;
        addLog(room, `🏃 ${name} a szél lépteivel rohan: még ${speedOf(t)} láb mozgás.`, t.hidden);
        if (modern && !free) disengage('közben');
      } else disengage('a szél lépteivel');
      return;
    }
    // Font of Magic: a spell slot into sorcery points (its level, up to the pool's maximum), or points into a spent slot (bonus action)
    case 'font-of-magic': {
      const lv = clampInt(p.slot, 1, 9, 1);
      const toSlot = p.mode === 'toSlot';
      const used = t.featureUsed?.sorcery ?? 0;
      const slots = casterInfo(room, t).slots;
      const spent = t.slotsUsed?.[lv - 1] ?? 0;
      // the 2024 sorcerer turns a slot into points with no action; the 2014 one and making a slot take a bonus action
      const text = hero.d.features.find((f) => normalizeFeatureName(f.name) === 'font of magic')?.text ?? '';
      const bonus = toSlot || !/Sorcery Points column/i.test(text);
      if (toSlot) {
        const price = slotPointCost(lv);
        if (!price) throw new UserError('Varázslópontokból legfeljebb 5. szintű hely lehet.');
        if ((left ?? 0) < price) throw new UserError(`Egy ${lv}. szintű helyhez ${price} varázslópont kell (${left ?? 0} van).`);
        if (spent <= 0) throw new UserError(`Nincs elhasznált ${lv}. szintű varázshelyed, amit visszatölthetnél.`);
      } else {
        if ((slots[lv - 1] ?? 0) - spent <= 0) throw new UserError(`Nincs szabad ${lv}. szintű varázshelyed.`);
        if (used <= 0) throw new UserError('A varázslópontjaid tele vannak.');
      }
      if (inCombat && strict && bonus) {
        if (b.combat.turnTokenId !== t.id) throw new UserError('Nem a te köröd.');
        if (t.bonusUsed) throw new UserError('A bónusz cselekvésedet már elhasználtad.');
      }
      if (inCombat && bonus) t.bonusUsed = true;
      t.slotsUsed ??= Array(9).fill(0);
      if (toSlot) {
        t.slotsUsed[lv - 1] -= 1;
        if (t.slotsUsed.every((n) => n <= 0)) delete t.slotsUsed;
        spendUses(t, rule, slotPointCost(lv));
      } else {
        t.slotsUsed[lv - 1] += 1;
        const back = Math.min(lv, used);
        t.featureUsed = { ...t.featureUsed, sorcery: used - back };
        if (!t.featureUsed.sorcery) delete t.featureUsed.sorcery;
      }
      const now = (featureMax(rule, hero.ctx) ?? 0) - (t.featureUsed?.sorcery ?? 0);
      addLog(
        room,
        toSlot
          ? `🔮 ${name} ${slotPointCost(lv)} varázslópontból visszatölt egy ${lv}. szintű varázshelyet (${now} pont maradt).`
          : `🔮 ${name} egy ${lv}. szintű varázshelyet varázslópontokká alakít: ${now} pont.`,
        t.hidden,
      );
      return;
    }
    case 'arcane-recovery': {
      const used = t.slotsUsed ?? [];
      const back = arcaneRecovery(used, level);
      const count = back.reduce((s, n) => s + n, 0);
      if (!count) throw new UserError('Nincs elhasznált varázshelyed, amit visszanyerhetnél.');
      t.slotsUsed = used.map((n, i) => n - back[i]);
      if (t.slotsUsed.every((n) => n <= 0)) delete t.slotsUsed;
      settle(1);
      addLog(
        room,
        `📖 ${name} Arkánus helyreállítása: ${back.flatMap((n, i) => (n ? [`${n}× ${i + 1}. szint`] : [])).join(', ')} varázshely visszatért.`,
        t.hidden,
      );
      return;
    }
    default:
      if (subclassFeature({ room, t, hero, rule, p, strict, settle, target })) return;
      throw new UserError('Ez a képesség még nem használható gombbal.');
  }
}
/** What a use costs in the turn: the 2014 Circle of the Moon shapes with a bonus action (Combat Wild Shape). */
const costOf = (rule: FeatureRule, hero: Hero): FeatureRule['cost'] => (rule.key === 'wild-shape-2014' && isMoon(hero) ? 'bonus' : rule.cost);
/**
 * What a shaped druid does with a bonus action: turn back, or (2014 Circle of the Moon) spend a spell slot to heal the form by 1d8 a
 * slot level.
 */
function doInForm(room: Room, actor: Actor, t: Token, p: Record<string, unknown>): void {
  if (!t.wild) throw new UserError('Nem vagy állatalakban.');
  const b = room.battle;
  const bonus = (): void => {
    if (!b.combat.active) return;
    if (actor.role !== 'dm') {
      if (b.combat.turnTokenId !== t.id) throw new UserError('Nem a te köröd.');
      if (t.bonusUsed) throw new UserError('A bónusz cselekvésedet már elhasználtad.');
    }
    t.bonusUsed = true;
  };
  if (p.mode === 'revert') {
    bonus();
    const was = shedForm(t)!;
    addLog(room, `🐾 ${publicName(t)} visszaalakul (${was}).`, t.hidden);
    return;
  }
  if (!t.wild.moon || t.wild.edition !== '2014') throw new UserError('Ez a Circle of the Moon (2014) képessége.');
  const lv = clampInt(p.slot, 1, 9, 1);
  if ((casterInfo(room, t).slots[lv - 1] ?? 0) - (t.slotsUsed?.[lv - 1] ?? 0) <= 0) throw new UserError(`Nincs szabad ${lv}. szintű varázshelyed.`);
  if (t.hp >= t.maxHp) throw new UserError('Az alakod életereje tele van.');
  bonus();
  t.slotsUsed ??= Array(9).fill(0);
  t.slotsUsed[lv - 1] += 1;
  const rolls = Array.from({ length: lv }, () => 1 + Math.floor(attackRng() * 8));
  const healed = healToken(
    room,
    t,
    rolls.reduce((s, r) => s + r, 0),
  );
  addLog(room, `🐾 ${publicName(t)} (${t.wild.name}): ${lv}. szintű varázshely → ${lv}d8 [${rolls.join(', ')}] → +${healed} HP`, t.hidden);
}
/** A druid who cannot go on in the form leaves it: dead, or incapacitated (2024), or unconscious (2014). */
export function shedWhereForced(room: Room): void {
  for (const t of room.battle.tokens) {
    if (!t.wild) continue;
    const enders = t.wild.edition === '2024' ? CANNOT_ACT : ['unconscious'];
    if (!t.dead && !t.conditions.some((c) => enders.includes(c))) continue;
    const was = shedForm(t)!;
    addLog(room, `🐾 ${publicName(t)} alakja megszűnik (${was}).`, t.hidden);
  }
}
