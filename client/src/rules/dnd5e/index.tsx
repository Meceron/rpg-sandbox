// The D&D 5e user interface: the attack panel, the turn actions, the spell panel, and the death saves in the token panel.
import { ActionBar } from './ActionBar';
import { AttackPanel } from './AttackPanel';
import { CharacterSheet } from './CharacterSheet';
import { CharacterWizard } from './CharacterWizard';
import { ConcentrationSavePanel } from './ConcentrationSavePanel';
import { DeathSavePanel } from './DeathSavePanel';
import { EffectList } from './Effects';
import { EncounterIdeas } from './EncounterIdeas';
import { EncounterMeter } from './EncounterMeter';
import { ExhaustionPanel } from './ExhaustionPanel';
import { FeaturePanel } from './FeaturePanel';
import { MarkPanel } from './MarkPanel';
import { MonsterPanel } from './MonsterPanel';
import { OpportunityAlerts } from './OpportunityAlerts';
import { RestPanel } from './RestPanel';
import { SpellEffectsForm } from './SpellEffectsForm';
import { SpellPanel } from './SpellPanel';
import { TacticsPanel } from './TacticsPanel';
import { TurnPanel } from './TurnPanel';
import { encounterRuleOf, getRuleset, suggestEncounters } from '@rpg/shared';
import { registerRulesUi, type RulesPanelProps, type TokenExtraProps } from '..';
import { useDiceChecks } from './diceChecks';

const Attack = ({ view, send, session, token, targeting }: RulesPanelProps) => (
  <AttackPanel
    view={view}
    send={send}
    session={session}
    token={token}
    targetId={targeting.id}
    setTargetId={targeting.setId}
    picking={targeting.picking}
    setPicking={targeting.setPicking}
  />
);
const Turn = ({ view, send, token }: RulesPanelProps) => <TurnPanel view={view} send={send} token={token} />;
const Spells = ({ view, send, token, targeting }: RulesPanelProps) => <SpellPanel view={view} send={send} token={token} targetId={targeting.id} />;
const Features = ({ view, send, token }: RulesPanelProps) => <FeaturePanel view={view} send={send} token={token} />;
const Rests = ({ view, send, token }: RulesPanelProps) => <RestPanel view={view} send={send} token={token} />;
/** The DM's monster: its Recharge / X/Day abilities and its legendary actions. */
const Monster = ({ view, send, token, targeting }: RulesPanelProps) => <MonsterPanel view={view} send={send} token={token} targetId={targeting.id} />;
/** A hero at 0 HP rolls death saves; nothing for anybody else. */
const Dying = ({ view, send, token, canRoll }: TokenExtraProps) =>
  token.kind === 'pc' && (token.hp === 0 || token.dead) ? <DeathSavePanel view={view} send={send} token={token} canRoll={canRoll} /> : null;

/** A concentrating hero was hurt: the saves its player rolls. */
const Concentration = ({ send, token, canRoll }: TokenExtraProps) => <ConcentrationSavePanel send={send} token={token} canRoll={canRoll} />;

/** Hunter's Mark, Hex: whom the hero marked; the mark is moved from a creature at 0 HP. */
const Mark = ({ view, send, token, canRoll }: TokenExtraProps) => <MarkPanel view={view} send={send} token={token} canRoll={canRoll} />;

/** Exhaustion: its level and table (the DM's and the hero's player's to set). */
const Exhaustion = ({ view, send, token }: TokenExtraProps) => <ExhaustionPanel view={view} send={send} token={token} />;

/** Cover, surprise, a grapple, a gaze averted, a shapechanger's form: the tactical states of a creature. */
const Tactics = ({ view, send, token }: TokenExtraProps) => <TacticsPanel view={view} send={send} token={token} />;

/** The buffs, marks and concentration on the creature, with what they do and until when. */
const Effects = ({ view, token }: TokenExtraProps) => <EffectList view={view} token={token} />;

registerRulesUi({
  engine: '5e',
  sidebar: [Attack, Turn, Monster, Features, Rests, Spells],
  commands: [
    { name: 'Támadás', icon: 'sword', plate: 'steel' },
    { name: 'Kör', icon: 'hourglass', plate: 'gold' },
    { name: 'Szörny', icon: 'claw', plate: 'blood' },
    { name: 'Képesség', icon: 'star', plate: 'gold' },
    { name: 'Pihenő', icon: 'moon', plate: 'frost' },
    { name: 'Varázslat', icon: 'bolt', plate: 'arcane' },
  ],
  tokenAlerts: [Dying, Concentration],
  tokenExtras: [Exhaustion, Tactics, Effects, Mark],
  TokenEffects: EffectList,
  Alerts: OpportunityAlerts,
  Bar: ActionBar,
  SpellEffects: SpellEffectsForm,
  Encounter: EncounterMeter,
  EncounterIdeas,
  suggestFoes: (rulesetId, worldId, levels, difficulty, monsters, land) => {
    const wish = { rule: encounterRuleOf(getRuleset(rulesetId, worldId)), levels, difficulty, ideas: 1 };
    const idea = suggestEncounters(monsters, { ...wish, land })[0] ?? suggestEncounters(monsters, wish)[0];
    return idea?.foes.map((f) => ({ monsterId: f.monsterId, count: f.count, hidden: false })) ?? [];
  },
  CharacterSheet,
  CharacterWizard,
  useDiceChecks,
});
