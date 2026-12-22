import { useEffect, useState } from 'react';
import type { AttackOption, RoomView, TokenView } from '@rpg/shared';
import type { Session } from '../../api';

/** What the token attacks with, as the server lists it (empty while asking). */
export function useAttackOptions(view: RoomView, session: Session, token: TokenView | null, allowed: boolean): AttackOption[] {
  const [options, setOptions] = useState<AttackOption[]>([]);
  // Shillelagh changes a club's option: the list is asked for again when it starts or ends
  const shillelagh = token?.riders?.find((r) => r.weaponDie)?.weaponDie ?? '';
  // in a fight only the weapons in hand are offered: the list changes with them and with the fight starting or ending
  const hands = `${view.battle.combat.active}:${token?.handItems?.filter((h) => h.held).map((h) => h.id)}`;
  // what a subclass changes on them: a longer reach in the own turn (Battering Roots), an effect going on (Elemental Attunement), a beast's shape
  const { combat } = view.battle;
  const changes = `${combat.active && combat.turnTokenId === token?.id}:${token?.riders?.filter((r) => r.by === token.id).map((r) => r.spell)}:${token?.wild?.monsterId ?? ''}`;
  const tokenId = token?.id;
  useEffect(() => {
    setOptions([]);
    if (!tokenId || !allowed) return;
    let live = true;
    fetch(`/api/rooms/${encodeURIComponent(session.code)}/tokens/${encodeURIComponent(tokenId)}/attacks`, {
      headers: { Authorization: `Bearer ${session.token}` },
    })
      .then((r) => (r.ok ? r.json() : []))
      .then((list: AttackOption[]) => live && setOptions(list))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [tokenId, token?.name, shillelagh, hands, changes, allowed, session.code, session.token]);
  return options;
}
