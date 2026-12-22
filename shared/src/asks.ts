// The decisions the server waits for (Token.asks): what each kind is called in the log, and how the alert above the map asks it.
interface AskText {
  /** In the log: "⏳ Lyra: Ogre hit: 12 damage – Uncanny Dodge?". */
  name: string;
  icon: string;
  question: string;
  yes: string;
}

export const ASKS = {
  dodge: { name: 'Rendkívüli kitérés', icon: '🤸', question: 'Rendkívüli kitérés (reakció): a sebzés fele?', yes: 'Kitérek' },
  hdefense: {
    name: "Superior Hunter's Defense",
    icon: '🏹',
    question: "Superior Hunter's Defense (reakció): ellenállás erre a sebzésre (és a típusára a kör végéig)?",
    yes: 'Védekezem',
  },
  indomitable: { name: 'Indomitable', icon: '🛡', question: 'Indomitable: újradobod a mentőt?', yes: 'Újradobom' },
  legendary: { name: 'Legendary Resistance', icon: '🐲', question: 'Legendary Resistance: a mentő sikeres legyen?', yes: 'Használom' },
  guardedmind: {
    name: 'Guarded Mind (Mage Slayer)',
    icon: '🧠',
    question: 'Guarded Mind (Mage Slayer): a mentő sikeres legyen? (rövid pihenőnként egyszer)',
    yes: 'Használom',
  },
  protect: { name: 'Protection (pajzs, reakció)', icon: '🛡', question: 'Protection (reakció): a pajzsoddal véded, a támadás hátránnyal megy?', yes: 'Védem' },
  intercept: { name: 'Interception (reakció)', icon: '🛡', question: 'Interception (reakció): 1d10 + jártassági bónusszal kevesebb sebzés?', yes: 'Közbelépek' },
  // the subclasses' reactions (reactions5e.ts): before the roll, after it, on the damage
  glorious: { name: 'Glorious Defense (reakció)', icon: '✨', question: 'Glorious Defense (reakció): + Karizma-módosító az AC-re?', yes: 'Védem' },
  flare: { name: 'Warding Flare (reakció)', icon: '☀️', question: 'Warding Flare (reakció): a támadás hátránnyal megy?', yes: 'Elvakítom' },
  wrath: {
    name: 'Wrath of the Storm (reakció)',
    icon: '⚡',
    question: 'Wrath of the Storm (reakció): Ügyesség-mentő, 2d8 villám-sebzés neki?',
    yes: 'Lesújtok',
  },
  guided: { name: 'Guided Strike', icon: '⚔', question: 'Guided Strike (Channel Divinity): +10 a dobásra?', yes: 'Használom' },
  blessing: { name: "War God's Blessing (reakció)", icon: '⚔', question: "War God's Blessing (Channel Divinity, reakció): +10 a dobására?", yes: 'Megáldom' },
  cutting: { name: 'Cutting Words (reakció)', icon: '🎶', question: 'Cutting Words (reakció): levonsz a dobásából egy inspirációs kockát?', yes: 'Kigúnyolom' },
  peerless: { name: 'Peerless Skill', icon: '🎶', question: 'Peerless Skill: hozzáadsz egy inspirációs kockát (csak találatnál fogy el)?', yes: 'Hozzáadom' },
  combatinsp: { name: 'Combat Inspiration (reakció)', icon: '🎶', question: 'Combat Inspiration (reakció): az inspirációs kockád az AC-dre?', yes: 'Kivédem' },
  field: { name: 'Protective Field (reakció)', icon: '🔮', question: 'Protective Field (reakció): pszi-kocka + Int le a sebzésből?', yes: 'Felfogom' },
  homing: { name: 'Homing Strikes', icon: '🔮', question: 'Homing Strikes: hozzáadsz egy pszi-kockát (csak találatnál fogy el)?', yes: 'Hozzáadom' },
} as const satisfies Record<string, AskText>;

export type AskKind = keyof typeof ASKS;
