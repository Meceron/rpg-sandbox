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
  useEffect(() => {
    setOptions([]);
    if (!token || !allowed) return;
    let live = true;
    fetch(`/api/rooms/${encodeURIComponent(session.code)}/tokens/${encodeURIComponent(token.id)}/attacks`, {
      headers: { Authorization: `Bearer ${session.token}` },
    })
      .then((r) => (r.ok ? r.json() : []))
      .then((list: AttackOption[]) => live && setOptions(list))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [token?.id, token?.name, shillelagh, hands, allowed, session.code, session.token]); // eslint-disable-line react-hooks/exhaustive-deps
  return options;
}
