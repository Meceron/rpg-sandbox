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
} as const satisfies Record<string, AskText>;

export type AskKind = keyof typeof ASKS;
