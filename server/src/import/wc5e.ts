// Parser for the Warcraft 5E supplement's bestiary (github.com/orjanbp/wc5etools, MIT): one markdown stat block per creature.
//   ---
//   title: "Ancient of Lore"  type: "plant"  cr: "7"
//   ---
//   > ## Ancient of Lore            > *Huge plant, neutral good*
//   > - **Armor Class** 15 (natural armor)   > - **Hit Points** 115 (11d12 + 44)   > - **Speed** 30 ft.
//   > |STR|DEX|...|  > |17 (+3)|8 (-1)|...|
//   > - **Saving Throws** Wis +8 ...  > ***Trait.*** text ...  > ### Actions  > ***Slam.*** ...
import { ABILITIES, crToNumber, modifier, type Ability, type MonsterDef, type Trait } from '@rpg/shared';

export const WC5E_SOURCE = 'WC5E';
export const WC5E_REPO = { owner: 'orjanbp', name: 'wc5etools', branch: 'master', dir: 'src/markdown-pages/bestiary/' };

const SIZES: Record<string, string> = { tiny: 'T', small: 'S', medium: 'M', large: 'L', huge: 'H', gargantuan: 'G' };

/** Markdown / HTML leftovers of the book's layout -> plain text. */
export function cleanText(s: string): string {
  return s
    .replace(/&shy;/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\*{1,3}([^*]+)\*{1,3}/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

const list = (s: string): string[] =>
  cleanText(s)
    .split(/[,;]\s*(?![^()]*\))/) // commas outside parentheses
    .map((x) => x.trim())
    .filter(Boolean);

function frontMatter(md: string): { meta: Record<string, string>; body: string } {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: md };
  const meta: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^(\w+):\s*"?(.*?)"?\s*$/);
    if (kv) meta[kv[1]] = kv[2];
  }
  return { meta, body: m[2] };
}

export interface ParseResult {
  monster: MonsterDef | null;
  warnings: string[];
}

/** One stat block (markdown file content) -> a bestiary entry. `slug` is the file name without .md. */
export function parseWc5eStatblock(markdown: string, slug: string): ParseResult {
  const warnings: string[] = [];
  const { meta, body } = frontMatter(markdown.replace(/\r\n/g, '\n'));
  const lines = body
    .split('\n')
    .map((l) => l.replace(/^\s*>\s?/, '').trimEnd())
    .filter((l) => !/^_{3,}$|^-{3,}$|^\s*$/.test(l) || false);

  const name = cleanText(meta.title || lines.find((l) => l.startsWith('## '))?.slice(3) || slug);
  const fail = (why: string): ParseResult => ({ monster: null, warnings: [`${name}: ${why}`] });

  // "*Huge plant, neutral good*"
  const kindLine = lines.find((l) => /^\*[^*].*\*$/.test(l.trim()) && /(tiny|small|medium|large|huge|gargantuan)/i.test(l));
  const kind = kindLine ? kindLine.trim().replace(/^\*|\*$/g, '') : '';
  const size = SIZES[(kind.match(/\b(tiny|small|medium|large|huge|gargantuan)\b/i)?.[1] ?? 'medium').toLowerCase()];
  const type = (meta.type || kind.replace(/^(swarm of )?\w+\s+/i, '').split(/[,(]/)[0] || 'humanoid').trim().toLowerCase();

  const field = (label: string): string | undefined => {
    const re = new RegExp(`^-?\\s*\\*\\*${label}\\*\\*\\s*(.*)$`, 'i');
    for (const l of lines) {
      const m = l.trim().match(re);
      if (m) return m[1];
    }
    return undefined;
  };

  const acText = field('Armor Class');
  const hpText = field('Hit Points');
  const speedText = field('Speed');
  if (!acText || !hpText) return fail('nincs Armor Class / Hit Points sor');
  const ac = Number(acText.match(/\d+/)?.[0]);
  const acNote = cleanText(acText.match(/\(([^)]*)\)/)?.[1] ?? '');
  const hp = Number(hpText.match(/\d+/)?.[0]);
  const hpFormula = cleanText(hpText.match(/\(([^)]*)\)/)?.[1] ?? '');
  if (!Number.isFinite(ac) || !Number.isFinite(hp)) return fail('érvénytelen AC / HP');
  const speedClean = cleanText(speedText ?? '30 ft.');
  const speed = Number(speedClean.match(/(\d+)\s*ft/)?.[1] ?? 30);

  // ability table: the row after the |STR|DEX|...| header
  const headIdx = lines.findIndex((l) => /^\|?\s*STR\s*\|/i.test(l.trim()));
  const abilities = {} as Record<Ability, number>;
  const row = headIdx >= 0 ? lines.slice(headIdx + 1).find((l) => /\d+\s*\(/.test(l)) : undefined;
  const scores = row ? [...row.matchAll(/(\d+)\s*\(/g)].map((m) => Number(m[1])) : [];
  if (scores.length !== 6) return fail('nincs 6 képesség a táblázatban');
  ABILITIES.forEach((a, i) => (abilities[a] = scores[i]));

  const skills = list(field('Skills') ?? '');
  const perception = skills.find((s) => /^perception/i.test(s))?.match(/[+-]\d+/)?.[0];
  const passive = perception !== undefined ? 10 + Number(perception) : 10 + modifier(abilities.wis);
  const senses = list((field('Senses') ?? '').replace(/passive Perception\s*(##|\d+)/i, `passive Perception ${passive}`));

  const cr = meta.cr || cleanText(field('Challenge') ?? '').match(/^[\d/]+/)?.[0] || '0';

  // sections of ***Name.*** entries (text may continue on the following lines)
  const sections: Record<'traits' | 'actions' | 'bonus' | 'reactions' | 'legendary', Trait[]> = {
    traits: [],
    actions: [],
    bonus: [],
    reactions: [],
    legendary: [],
  };
  let current: keyof typeof sections | null = 'traits';
  let last: Trait | null = null;
  let started = false; // entries only start after the Challenge line (the properties come before)
  for (const raw of lines) {
    const l = raw.trim();
    if (/^\*\*\*?Challenge|^-?\s*\*\*Challenge\*\*/i.test(l)) {
      started = true;
      continue;
    }
    const head = l.match(/^#{1,4}\s*(.+)$/);
    if (head && started) {
      head[1] = cleanText(head[1]);
      const h = head[1].toLowerCase();
      current = h.startsWith('bonus')
        ? 'bonus'
        : h.startsWith('reaction')
          ? 'reactions'
          : h.startsWith('legendary')
            ? 'legendary'
            : h.startsWith('action')
              ? 'actions'
              : null;
      if (current === null) warnings.push(`${name}: "${head[1]}" szakasz kihagyva`);
      last = null;
      continue;
    }
    if (!started || !current) continue;
    const entry = l.match(/^\*{2,3}([^*]+?)\.?\*{2,3}\.?\s*(.*)$/);
    if (entry) {
      last = { name: cleanText(entry[1]).replace(/\.$/, ''), text: cleanText(entry[2]) };
      sections[current].push(last);
    } else if (last && l && !l.startsWith('|') && !l.startsWith('#')) {
      last.text = cleanText(`${last.text ?? ''} ${l}`);
    }
  }
  for (const list of Object.values(sections)) for (const t of list) if (!t.text) delete t.text;

  return {
    monster: {
      id: `wc5e-${slug}`,
      name,
      source: WC5E_SOURCE,
      size,
      type,
      cr,
      crNum: crToNumber(cr),
      ac,
      ...(acNote ? { acNote } : {}),
      hp,
      ...(hpFormula ? { hpFormula } : {}),
      speed,
      speedText: speedClean,
      abilities,
      initBonus: modifier(abilities.dex),
      saves: list(field('Saving Throws') ?? ''),
      skills,
      senses,
      passive,
      languages: list(field('Languages') ?? '').filter((x) => x !== '—' && x !== '-'),
      resist: list(field('Damage Resistances') ?? ''),
      immune: list(field('Damage Immunities') ?? ''),
      vulnerable: list(field('Damage Vulnerabilities') ?? ''),
      conditionImmune: list(field('Condition Immunities') ?? ''),
      traits: sections.traits,
      actions: sections.actions,
      bonus: sections.bonus,
      reactions: sections.reactions,
      legendary: sections.legendary,
    },
    warnings,
  };
}
