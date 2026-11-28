// Picks one item per calendar day so that nothing repeats until every item
// has been shown once. Items are shuffled into a fixed order for each
// "cycle" of N days (seeded by the cycle number), and day k of the cycle
// shows item k. It's pure date math, so every device agrees and no
// "already shown" history needs to be stored.

const DAY_MS = 24 * 60 * 60 * 1000;

// Whole days since 1970-01-01 for the *local* calendar date (DST-safe).
export function localDayNumber(date = new Date()) {
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS);
}

// Small deterministic PRNG (mulberry32)
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffledIndexes(n, seed) {
  const rand = mulberry32(seed);
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

function cycleOrder(n, cycle) {
  const order = shuffledIndexes(n, cycle * 7919 + 17);
  // Don't show the same item on the last day of one cycle and the first of the next
  if (n > 1) {
    const prev = shuffledIndexes(n, (cycle - 1) * 7919 + 17);
    if (order[0] === prev[n - 1]) [order[0], order[1]] = [order[1], order[0]];
  }
  return order;
}

/**
 * @param {Array} items  stable-ordered list (e.g. sorted by id)
 * @param {Date} date
 * @returns {{ item, dayInCycle: number, cycleLength: number }}
 */
export function pickForDay(items, date = new Date()) {
  const n = items.length;
  if (!n) return { item: null, dayInCycle: 0, cycleLength: 0 };

  const day = localDayNumber(date);
  const cycle = Math.floor(day / n);
  const dayInCycle = day % n;

  return {
    item: items[cycleOrder(n, cycle)[dayInCycle]],
    dayInCycle: dayInCycle + 1,
    cycleLength: n,
  };
}
