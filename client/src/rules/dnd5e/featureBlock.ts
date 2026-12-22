import type { FeatureView } from '@rpg/shared';

/** What the viewer's token is doing now: the turn's economy and whether it can act at all. */
export interface FeatureState {
  isDm: boolean;
  /** The token is held by a condition (a player cannot act; the DM may anyway). */
  stuck: boolean;
  combatActive: boolean;
  ownTurn: boolean;
  bonusUsed: boolean;
  actionUsed: boolean;
}

/** Why a feature cannot be used right now ('' = it can). The same rules the server checks, so a button is greyed out before a message is refused. */
export function featureBlock(f: FeatureView, s: FeatureState): string {
  if (f.active) return ''; // ending a rage is free
  // Indomitable is armed ahead (no action): a stunned fighter may do it too
  if (s.stuck && !f.key.startsWith('indomitable')) return 'Most nem cselekedhetsz.';
  if (f.left !== null && f.left <= 0 && f.key !== 'font-of-magic' && !f.revive)
    return `Nincs több használat (${f.recharge === 'short' ? 'rövid' : 'hosszú'} pihenőig).`;
  if (f.restOnly && s.combatActive) return 'Csak harcon kívül.';
  // in the hero's own turn the DM is bound too (#36); out of it the DM is free
  if (s.combatActive && (!s.isDm || s.ownTurn) && f.cost !== 'none') {
    if (!s.ownTurn) return 'Nem a te köröd.';
    if (f.cost === 'bonus' && s.bonusUsed) return 'A bónusz cselekvésed már elhasználtad.';
    if (f.cost === 'action' && s.actionUsed) return 'Az akciód már elhasználtad.';
  }
  if (f.key === 'action-surge' && (!s.combatActive || !s.actionUsed)) return s.combatActive ? 'Előbb használd el az akciódat.' : 'Csak harcban.';
  return '';
}
