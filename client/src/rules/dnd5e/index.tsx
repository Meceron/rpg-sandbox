// The D&D 5e user interface: the attack panel, the turn actions, the spell panel, and the death saves in the token panel.
import { AttackPanel } from './AttackPanel';
import { CharacterSheet } from './CharacterSheet';
import { CharacterWizard } from './CharacterWizard';
import { DeathSavePanel } from './DeathSavePanel';
import { FeaturePanel } from './FeaturePanel';
import { SpellPanel } from './SpellPanel';
import { TurnPanel } from './TurnPanel';
import { registerRulesUi, type RulesPanelProps, type TokenExtraProps } from '..';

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
const Spells = ({ view, send, token }: RulesPanelProps) => <SpellPanel view={view} send={send} token={token} />;
const Features = ({ view, send, token }: RulesPanelProps) => <FeaturePanel view={view} send={send} token={token} />;
/** A hero at 0 HP rolls death saves; nothing for anybody else. */
const Dying = ({ view, send, token, canRoll }: TokenExtraProps) =>
  token.kind === 'pc' && (token.hp === 0 || token.dead) ? <DeathSavePanel view={view} send={send} token={token} canRoll={canRoll} /> : null;

registerRulesUi({ engine: '5e', sidebar: [Attack, Turn, Features, Spells], tokenExtras: [Dying], CharacterSheet, CharacterWizard });
