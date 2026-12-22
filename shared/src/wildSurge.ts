// The Wild Magic Surge tables of the two editions: which row a d100 gives, a short summary of each for the log and the button of Tamed
// Surge. What a row does is in server/src/rules/surge5e.ts; the rows with nothing to count are told, and the DM plays them.

export interface SurgeRow {
  from: number;
  to: number;
  key: string;
  text: string;
}

const table = (rows: [from: number, key: string, text: string][]): SurgeRow[] =>
  rows.map(([from, key, text], i) => ({ from, to: (rows[i + 1]?.[0] ?? 101) - 1, key, text }));

export const SURGE_TABLES: Record<'2014' | '2024', SurgeRow[]> = {
  '2014': table([
    [1, 'every-turn', '1 percig minden köröd elején újra dobsz a táblázatra'],
    [3, 'see-invisible', '1 percig látod a láthatatlan lényeket'],
    [5, 'modron', 'egy modron jelenik meg melletted 1 percre (a DM vezeti)'],
    [7, 'fireball', 'Fireball (3. szintű), rád központozva'],
    [9, 'magic-missile', 'Magic Missile 5. szinten'],
    [11, 'height', 'd10 hüvelykkel változik a magasságod (páratlan: alacsonyabb, páros: magasabb)'],
    [13, 'confusion', 'Confusion, rád központozva'],
    [15, 'regen', '1 percig minden köröd elején 5 életerőt kapsz vissza'],
    [17, 'beard', 'hosszú tollszakállad nő, amíg nem tüsszentesz'],
    [19, 'grease', 'Grease, rád központozva'],
    [21, 'weak-saves', 'a következő, mentőt kérő varázslatod ellen hátránnyal mentenek (1 percig)'],
    [23, 'blue', 'élénkkék lesz a bőröd (Remove Curse szünteti meg)'],
    [25, 'third-eye', '1 percig harmadik szem a homlokodon: előny a látáson alapuló Észlelésre'],
    [27, 'swift', '1 percig az 1 akciós varázslataid bónusz cselekvésként is mennek'],
    [29, 'teleport', 'legfeljebb 60 lábra teleportálsz, ahová látsz'],
    [31, 'astral', 'az Asztrális síkra kerülsz a következő köröd végéig'],
    [33, 'max-damage', 'a következő sebző varázslatod kockái a legnagyobbat érik (1 percig)'],
    [35, 'age', 'd10 évet változik a korod (páratlan: fiatalabb, páros: idősebb)'],
    [37, 'flumphs', '1d6 flumph jelenik meg 60 lábon belül, tőled megrémülve, 1 percre (a DM vezeti)'],
    [39, 'heal', '2d10 életerőt kapsz vissza'],
    [41, 'potted-plant', 'cserepes növény leszel a következő köröd elejéig: Cselekvésképtelen, minden sebzésre sérülékeny'],
    [43, 'blink-step', '1 percig minden körödben bónusz cselekvésként 20 lábat teleportálhatsz'],
    [45, 'levitate', 'Levitate magadra'],
    [47, 'unicorn', 'egy egyszarvú jelenik meg 5 lábon belül 1 percre (a DM vezeti)'],
    [49, 'mute', '1 percig nem tudsz beszélni, rózsaszín buborékok jönnek a szádból'],
    [51, 'shielded', '1 percig +2 AC, és nem fog a Magic Missile'],
    [53, 'sober', '5d6 napig nem hat rád az alkohol'],
    [55, 'bald', 'kihullik a hajad, 24 óra alatt nő vissza'],
    [57, 'flammable', '1 percig meggyullad, amihez hozzáérsz, ha gyúlékony, és senki nem viseli'],
    [59, 'slot-back', 'visszajön a legalacsonyabb elhasznált varázshelyed'],
    [61, 'shouting', '1 percig csak kiabálni tudsz'],
    [63, 'fog-cloud', 'Fog Cloud, rád központozva'],
    [65, 'lightning', 'legfeljebb három lény 30 lábon belül 4d10 villámsebzést kap'],
    [67, 'frightened', 'megrémülsz a legközelebbi lénytől a következő köröd végéig'],
    [69, 'invisible-each', '30 lábon belül mindenki láthatatlan 1 percig (amíg nem támad vagy varázsol)'],
    [71, 'resist-all', '1 percig minden sebzésnek ellenállsz'],
    [73, 'poison', 'egy véletlen lény 60 lábon belül 1d4 órára Mérgezett'],
    [75, 'glow', '1 percig 30 lábra ragyogsz: aki 5 lábon belül fejezi be a körét, megvakul a következő köre végéig'],
    [77, 'polymorph', 'Polymorph magadra: sikertelen mentőre birka leszel'],
    [79, 'butterflies', '1 percig pillangók és virágszirmok röpködnek körülötted 10 lábon belül'],
    [81, 'extra-action', 'azonnal kapsz még egy akciót'],
    [83, 'drain-all', '30 lábon belül mindenki 1d10 nekrotikus sebzést kap, te annyit gyógyulsz, amennyi összesen'],
    [85, 'mirror-image', 'Mirror Image'],
    [87, 'fly', 'Fly egy véletlen lényre 60 lábon belül'],
    [89, 'invisible', '1 percig láthatatlan és hangtalan vagy (amíg nem támadsz vagy varázsolsz)'],
    [91, 'reincarnate', 'ha 1 percen belül meghalsz, azonnal életre kelsz, mint a Reincarnate-től'],
    [93, 'grow', '1 percre egy méretkategóriával nagyobb leszel'],
    [95, 'pierced', 'te és 30 lábon belül mindenki 1 percig sérülékeny a szúró sebzésre'],
    [97, 'music', '1 percig halk, légies zene szól körülötted'],
    [99, 'points-back', 'visszakapod az összes varázslópontodat'],
  ]),
  '2024': table([
    [1, 'every-turn', '1 percig minden köröd elején újra dobsz a táblázatra'],
    [5, 'friend', 'd4: egy barátságos lény jelenik meg 60 lábon belül 1 percre (1 duodrone, 2 flumph, 3 monodrone, 4 egyszarvú; a DM vezeti)'],
    [9, 'regen', '1 percig minden köröd elején 5 életerőt kapsz vissza'],
    [13, 'weak-saves', 'a következő, mentőt kérő varázslatod ellen hátránnyal mentenek (1 percig)'],
    [
      17,
      'odd',
      'd8, 1 percig: 1 légies zene, 2 egy mérettel nagyobb leszel, 3 tollszakáll, 4 csak kiabálni tudsz, 5 pillangók 10 lábon belül, 6 harmadik szem (előny az Észlelésre), 7 rózsaszín buborékok, 8 kék bőr 24 óráig',
    ],
    [21, 'swift', '1 percig az 1 akciós varázslataid bónusz cselekvésként is mennek'],
    [25, 'astral', 'az Asztrális síkra kerülsz a következő köröd végéig'],
    [29, 'max-damage', 'a következő sebző varázslatod kockái a legnagyobbat érik (1 percig)'],
    [33, 'resist-all', '1 percig minden sebzésnek ellenállsz'],
    [37, 'potted-plant', 'cserepes növény leszel a következő köröd elejéig: Cselekvésképtelen, minden sebzésre sérülékeny'],
    [41, 'blink-step', '1 percig minden körödben bónusz cselekvésként 20 lábat teleportálhatsz'],
    [45, 'invisible-all', 'te és legfeljebb három lény 30 lábon belül láthatatlan 1 percig (amíg nem támad vagy varázsol)'],
    [49, 'shielded', '1 percig +2 AC, és nem fog a Magic Missile'],
    [53, 'extra-action', 'azonnal kapsz még egy akciót'],
    [
      57,
      'spell',
      'd10, egy varázslat: 1 Confusion, 2 Fireball, 3 Fog Cloud, 4 Fly, 5 Grease, 6 Levitate, 7 Magic Missile (5. szinten), 8 Mirror Image, 9 Polymorph magadra (kecske), 10 See Invisibility',
    ],
    [61, 'flammable', '1 percig meggyullad, amihez hozzáérsz, ha gyúlékony, és senki nem viseli'],
    [65, 'reincarnate', 'ha 1 órán belül meghalsz, azonnal életre kelsz, mint a Reincarnate-től'],
    [69, 'frightened', 'megrémülsz a legközelebbi lénytől a következő köröd végéig'],
    [73, 'teleport', 'legfeljebb 60 lábra teleportálsz, ahová látsz'],
    [77, 'poison', 'egy véletlen lény 60 lábon belül 1d4 órára Mérgezett'],
    [81, 'glow', '1 percig 30 lábra ragyogsz: aki 5 lábon belül fejezi be a körét, megvakul a következő köre végéig'],
    [85, 'drain', 'legfeljebb három lény 30 lábon belül 1d10 nekrotikus sebzést kap, te annyit gyógyulsz, amennyi összesen'],
    [89, 'lightning', 'legfeljebb három lény 30 lábon belül 4d10 villámsebzést kap'],
    [93, 'pierced', 'te és 30 lábon belül mindenki 1 percig sérülékeny a szúró sebzésre'],
    [
      97,
      'boon',
      'd6: 1 gyógyulsz 2d10-et, 2 egy társad gyógyul 2d10-et, 3 visszajön a legalacsonyabb helyed, 4 egy társadé jön vissza, 5 minden varázslópontod, 6 a 17–20. sor minden hatása',
    ],
  ]),
};

/** The table of a Wild Magic Surge feature: known by its first row (or by the d20 it wants); null: a table of somebody's own. */
export function surgeTableOf(text: string): SurgeRow[] | null {
  if (/\b01\s*[–-]\s*04\s*:/.test(text)) return SURGE_TABLES['2024'];
  if (/\b01\s*[–-]\s*02\s*:/.test(text)) return SURGE_TABLES['2014'];
  if (/\b0?1\s*[–-]\s*\d{2,3}\s*:/.test(text)) return null;
  return SURGE_TABLES[/\broll a 20\b/i.test(text) ? '2024' : '2014'];
}
export const surgeRowAt = (rows: SurgeRow[], n: number): SurgeRow | undefined => rows.find((r) => n >= r.from && n <= r.to);

/** The effects of a surge that last: the name of the state on the token. */
export const WILD = {
  everyTurn: 'Vad mágia: minden körben',
  see: 'Vad mágia: láthatatlant lát',
  regen: 'Vad mágia: gyógyulás',
  weakSaves: 'Vad mágia: gyenge mentők',
  max: 'Vad mágia: teljes sebzés',
  swift: 'Vad mágia: gyors varázslás',
  teleport: 'Vad mágia: teleport',
  step: 'Vad mágia: villanás',
  astral: 'Asztrális sík',
  plant: 'Cserepes növény',
  shielded: 'Vad mágia: pajzs',
  resist: 'Vad mágia: ellenállás',
  pierced: 'Vad mágia: sebezhető',
  glow: 'Vad mágia: ragyogás',
  other: 'Vad mágia',
} as const;

/** The invocable rows of Tamed Surge (2024): any but the last. */
export const TAMED_ROWS = SURGE_TABLES['2024'].slice(0, -1);
