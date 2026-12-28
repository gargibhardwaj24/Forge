import { DAY, uid } from './util';

const ago = (d, h = 0) => new Date(Date.now() - d * DAY - h * 3600000).toISOString();
const e = (d, type, text = '', meta) => ({ id: uid(), at: ago(d, 1), type, text, ...(meta ? { meta } : {}) });
const st = (d, from, to, text = '') => e(d, 'status', text, { from, to });
const ms = (title, doneDaysAgo) => ({
  id: uid(),
  title,
  done: doneDaysAgo != null,
  doneAt: doneDaysAgo != null ? ago(doneDaysAgo) : null,
});
const P = (o) => ({
  id: uid(),
  description: '',
  progress: 0,
  stack: [],
  links: [],
  currentFocus: '',
  nextAction: '',
  milestones: [],
  notes: '',
  lastWorkedAt: null,
  snoozedUntil: null,
  shippedAt: null,
  timeline: [],
  ...o,
  reviewedAt: o.reviewedAt ?? o.lastWorkedAt ?? o.createdAt,
});

/** Sample data so the app demonstrates its reminders on first open. Dates are relative to today. */
export function seed() {
  return [
    P({
      name: 'Spyder',
      description: 'Visual web crawler that maps a site’s link structure and flags broken pages.',
      status: 'building',
      progress: 45,
      stack: ['React', 'Node.js', 'Express', 'MongoDB'],
      links: [{ id: uid(), url: 'https://github.com/you/spyder' }],
      currentFocus: 'authentication (JWT + refresh tokens)',
      nextAction: 'Write the /auth/refresh endpoint and rotate tokens',
      milestones: [
        ms('Crawler core', 40),
        ms('Link graph visualization', 18),
        ms('User accounts & auth'),
        ms('Scheduled crawls'),
        ms('Public beta'),
      ],
      notes:
        'Auth plan: access token 15m, refresh 7d in an httpOnly cookie.\nRate-limit crawls per domain before beta.',
      createdAt: ago(74),
      lastWorkedAt: ago(10, 3),
      timeline: [
        e(10, 'focus', 'authentication (JWT + refresh tokens)'),
        e(10, 'log', 'Login + signup routes done, passwords hashed with bcrypt.'),
        e(14, 'progress', '', { from: 35, to: 45 }),
        e(18, 'milestone', 'Link graph visualization'),
        e(22, 'log', 'Graph renders 2k nodes smoothly after moving from SVG to canvas.'),
        e(40, 'milestone', 'Crawler core'),
        st(52, 'planned', 'building'),
        st(60, 'idea', 'planned'),
        e(74, 'created', 'Idea captured'),
      ],
    }),
    P({
      name: 'Pocket Ledger',
      description: 'Offline-first expense tracker PWA with monthly budgets.',
      status: 'building',
      progress: 70,
      stack: ['React', 'Vite', 'IndexedDB', 'PWA'],
      links: [
        { id: uid(), url: 'https://github.com/you/pocket-ledger' },
        { id: uid(), url: 'https://pocket-ledger.vercel.app' },
      ],
      currentFocus: 'monthly budget view',
      nextAction: 'Add a category colour picker',
      milestones: [ms('Add / edit expenses', 30), ms('Offline sync', 12), ms('Budgets'), ms('Ship v1')],
      createdAt: ago(45),
      lastWorkedAt: ago(1, 2),
      timeline: [
        e(1, 'log', 'Budget bars per category, still need colours.'),
        e(3, 'focus', 'monthly budget view'),
        e(12, 'milestone', 'Offline sync'),
        e(20, 'progress', '', { from: 40, to: 60 }),
        e(30, 'milestone', 'Add / edit expenses'),
        st(38, 'idea', 'building'),
        e(45, 'created', 'Idea captured'),
      ],
    }),
    P({
      name: 'Lingo Cards',
      description: 'Flashcards app with spaced repetition for the words I keep forgetting.',
      status: 'building',
      progress: 20,
      stack: ['React Native', 'Expo'],
      currentFocus: 'spaced-repetition scheduler',
      nextAction: 'Port the SM-2 algorithm and write tests for it',
      milestones: [ms('Deck CRUD', 15), ms('Review session'), ms('Streaks')],
      createdAt: ago(28),
      lastWorkedAt: ago(8, 4),
      timeline: [
        e(8, 'focus', 'spaced-repetition scheduler'),
        e(15, 'milestone', 'Deck CRUD'),
        st(21, 'planned', 'building'),
        st(25, 'idea', 'planned'),
        e(28, 'created', 'Idea captured'),
      ],
    }),
    P({
      name: 'Recipe Scaler',
      description: 'Paste any recipe URL, scale the servings, convert the units.',
      status: 'building',
      progress: 30,
      stack: ['Next.js', 'Tailwind'],
      currentFocus: 'parsing ingredient quantities from scraped HTML',
      nextAction: 'Handle fractions like “1 ½ cups”',
      createdAt: ago(80),
      lastWorkedAt: ago(52),
      timeline: [
        e(52, 'log', 'Scraper works on 3 of 5 test sites.'),
        e(55, 'focus', 'parsing ingredient quantities from scraped HTML'),
        st(64, 'idea', 'building'),
        e(80, 'created', 'Idea captured'),
      ],
    }),
    P({
      name: 'Desk Pet',
      description: 'A tiny pixel cat that lives on your desktop and reacts when you type.',
      status: 'paused',
      progress: 55,
      stack: ['Electron', 'Canvas'],
      currentFocus: 'sleep / idle animations',
      nextAction: 'Draw the 4-frame sleeping sprite',
      milestones: [ms('Transparent window', 70), ms('Walk cycle', 55), ms('Reacts to typing'), ms('Tray menu')],
      createdAt: ago(96),
      lastWorkedAt: ago(48),
      reviewedAt: ago(41),
      timeline: [
        st(41, 'building', 'paused', 'Exams. Coming back after.'),
        e(48, 'log', 'Walk cycle feels right now, 8fps.'),
        e(55, 'milestone', 'Walk cycle'),
        e(70, 'milestone', 'Transparent window'),
        st(85, 'idea', 'building'),
        e(96, 'created', 'Idea captured'),
      ],
    }),
    P({
      name: 'Habit API',
      description: 'Minimal REST API + CLI for tracking habits from the terminal.',
      status: 'planned',
      stack: ['Go', 'SQLite'],
      nextAction: 'Sketch the data model',
      createdAt: ago(40),
      reviewedAt: ago(34),
      timeline: [st(34, 'idea', 'planned'), e(40, 'created', 'Idea captured')],
    }),
    P({
      name: 'AI commit message writer',
      description: 'CLI that reads your staged diff and suggests a conventional commit message.',
      status: 'idea',
      createdAt: ago(3),
      timeline: [e(3, 'created', 'Idea captured')],
    }),
    P({
      name: 'Plant watering tracker',
      description: 'ESP32 + soil sensor that pings my phone when a plant is thirsty.',
      status: 'idea',
      stack: ['ESP32', 'MQTT'],
      createdAt: ago(12),
      timeline: [e(12, 'created', 'Idea captured')],
    }),
    P({
      name: 'Typing game for kids',
      description: 'Letters fall like rain, you type them before they land.',
      status: 'idea',
      createdAt: ago(25),
      timeline: [e(25, 'created', 'Idea captured')],
    }),
    P({
      name: 'Hackathon team finder',
      description: 'Match people by skills + timezone a week before a hackathon.',
      status: 'idea',
      createdAt: ago(63),
      timeline: [e(63, 'created', 'Idea captured')],
    }),
    P({
      name: 'Markdown → slides CLI',
      description: '',
      status: 'idea',
      createdAt: ago(90),
      timeline: [e(90, 'created', 'Idea captured')],
    }),
    P({
      name: 'Portfolio v3',
      description: 'Personal site, rebuilt with case studies instead of a project grid.',
      status: 'shipped',
      progress: 100,
      stack: ['Astro', 'Tailwind'],
      links: [
        { id: uid(), url: 'https://github.com/you/portfolio' },
        { id: uid(), url: 'https://you.github.io' },
      ],
      milestones: [ms('Design in Figma', 100), ms('Case studies', 70), ms('Deploy', 50)],
      createdAt: ago(120),
      lastWorkedAt: ago(50),
      shippedAt: ago(50),
      timeline: [
        st(50, 'building', 'shipped'),
        e(50, 'milestone', 'Deploy'),
        e(70, 'milestone', 'Case studies'),
        st(105, 'planned', 'building'),
        st(112, 'idea', 'planned'),
        e(120, 'created', 'Idea captured'),
      ],
    }),
    P({
      name: 'Focus Blocker',
      description: 'Chrome extension that blocks distracting sites during focus blocks.',
      status: 'shipped',
      progress: 100,
      stack: ['JavaScript', 'Chrome APIs'],
      createdAt: ago(200),
      lastWorkedAt: ago(160),
      shippedAt: ago(160),
      timeline: [st(160, 'building', 'shipped'), st(185, 'idea', 'building'), e(200, 'created', 'Idea captured')],
    }),
    P({
      name: 'Crypto price bot',
      description: 'Telegram bot for price alerts.',
      status: 'archived',
      progress: 15,
      createdAt: ago(130),
      reviewedAt: ago(80),
      timeline: [
        st(80, 'building', 'archived', 'Lost interest — plenty of these exist already.'),
        st(110, 'idea', 'building'),
        e(130, 'created', 'Idea captured'),
      ],
    }),
  ];
}

const signature = (p) =>
  JSON.stringify([
    p.name, p.description, p.status, p.currentFocus, p.nextAction, p.notes, p.stack, p.github?.repo || null,
    p.timeline.length, p.links.map((l) => l.url), p.milestones.map((m) => [m.title, m.done]),
  ]);

/** A sample project nobody has edited: not worth saving to an account. */
export function isUntouchedSample(p) {
  const s = signature(p);
  return seed().some((x) => signature(x) === s);
}
