// Where the picture of a spell icon comes from: a Wowhead icon name (hotlinked from their image server: it is Blizzard's art, so none of
// it is stored here) or a file of an installed icon pack (served by this server at /icon-packs/<pack>/images/<file>).
import { WOWHEAD_ICONS, type SpellIcon } from '@rpg/shared';

export const wowheadIconUrl = (name: string): string => `https://wow.zamimg.com/images/wow/icons/large/${name}.jpg`;

export const iconRefUrl = (icon: SpellIcon): string =>
  icon.pack === WOWHEAD_ICONS ? wowheadIconUrl(icon.name) : `/icon-packs/${icon.pack}/images/${icon.name}`;
