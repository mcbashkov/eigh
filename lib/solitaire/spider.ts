import {
  type Card,
  createCards,
  faceUp,
  KING,
  type Move,
  type PileId,
  pileIds,
  range,
  type Rules,
  type Search,
  shuffled,
  type Step,
  type Suit,
  SUITS,
  type Table,
  topOf,
  turnTop,
} from "@/lib/solitaire/core";
import { encodePile, rankAt, replaced, suitAt } from "@/lib/solitaire/solver";

export interface SpiderOptions {
  /** How many suits the eight sets of thirteen cards come in. */
  suits: 1 | 2 | 3 | 4;
}

const COLUMNS = pileIds("t", 10);
const FOUNDATIONS = pileIds("f", 8);
const SETS = 8;

const isColumn = (pile: PileId) => pile[0] === "t";

/** How many cards at the top of a column run down in one suit. */
function runLength(cards: Card[]) {
  let count = Math.min(1, cards.length);
  for (; count < cards.length; count++) {
    const upper = cards[cards.length - count];
    const lower = cards[cards.length - count - 1];
    if (!lower.faceUp || lower.suit !== upper.suit || lower.rank !== upper.rank + 1) break;
  }
  return count;
}

/** Takes every full run from king to ace off the columns, and turns over what it covered. */
function clearRuns(piles: Table["piles"]) {
  const next = { ...piles };
  for (const pile of COLUMNS) {
    if (runLength(next[pile]) < KING) continue;
    const foundation = FOUNDATIONS.find((id) => next[id].length === 0)!;
    next[foundation] = next[pile].slice(-KING);
    next[pile] = turnTop(next[pile].slice(0, -KING));
  }
  return next;
}

export function spider({ suits }: SpiderOptions): Rules {
  const packs = range(SETS / 4).map((pack) =>
    range(4).map((place): Suit => SUITS[(pack * 4 + place) % suits]),
  );

  const canLift: Rules["canLift"] = ({ piles }, pile, count) =>
    isColumn(pile) && count >= 1 && count <= runLength(piles[pile]);

  const isLegal: Rules["isLegal"] = (table, move) => {
    const { piles } = table;
    if (move.kind === "stock") {
      return piles.stock.length > 0 && COLUMNS.every((pile) => piles[pile].length > 0);
    }

    const { from, to, count } = move;
    if (from === to || !piles[from] || !piles[to] || !isColumn(to)) return false;
    if (!canLift(table, from, count)) return false;
    const top = topOf(piles[to]);
    return !top || top.rank === piles[from][piles[from].length - count].rank + 1;
  };

  return {
    piles: ["stock", ...FOUNDATIONS, ...COLUMNS],
    columns: 10,
    spots: [
      { pile: "stock", x: 0, bundle: COLUMNS.length },
      ...FOUNDATIONS.map((pile, i) => ({ pile, x: 2 + i })),
      ...COLUMNS.map((pile, x) => ({ pile, x, row: 1 as const, fan: "down" as const })),
    ],

    deal(seed) {
      const deck = shuffled(createCards(packs), seed);
      const piles: Table["piles"] = {};
      let next = 0;
      for (const pile of FOUNDATIONS) piles[pile] = [];
      COLUMNS.forEach((pile, x) => {
        const size = x < 4 ? 6 : 5;
        piles[pile] = turnTop(deck.slice(next, next + size));
        next += size;
      });
      piles.stock = deck.slice(next);
      return { piles, turns: 0 };
    },

    isLegal,
    canLift,
    isWon: ({ piles }) => FOUNDATIONS.every((pile) => piles[pile].length === KING),

    apply(table, move) {
      const { piles } = table;
      const next = { ...piles };

      if (move.kind === "stock") {
        next.stock = piles.stock.slice(0, -COLUMNS.length);
        const row = piles.stock.slice(-COLUMNS.length).reverse();
        COLUMNS.forEach((pile, x) => (next[pile] = [...piles[pile], faceUp(row[x])]));
      } else {
        const cut = piles[move.from].length - move.count;
        next[move.from] = turnTop(piles[move.from].slice(0, cut));
        next[move.to] = [...piles[move.to], ...piles[move.from].slice(cut)];
      }

      return { ...table, piles: clearRuns(next) };
    },

    targets(table, from, count) {
      const { piles } = table;
      const legal = COLUMNS.filter((to) => isLegal(table, { kind: "move", from, to, count }));
      const suit = piles[from][piles[from].length - count]?.suit;
      const filled = legal.filter((to) => piles[to].length > 0);
      const idle = piles[from].length === count;
      return [
        ...filled.filter((to) => topOf(piles[to])!.suit === suit),
        ...filled.filter((to) => topOf(piles[to])!.suit !== suit),
        ...legal.filter((to) => piles[to].length === 0 && !idle),
      ];
    },

    refusal: ({ piles }, pile) =>
      pile === "stock" && piles.stock.length > 0
        ? "Put a card in every empty column before you deal a new row."
        : null,

    search: (table) => searchFrom(table) as Search<unknown>,
  };
}

interface State {
  columns: string[];
  /** How many cards at the bottom of each column are face down. */
  hidden: number[];
  /** The rows still to be dealt, next one first. */
  rows: string[];
  /** How many full runs are out of the way. */
  done: number;
}

function searchFrom({ piles }: Table): Search<State> {
  const columns = COLUMNS.map((pile) => piles[pile]);
  const order = encodePile([...piles.stock].reverse());

  return {
    start: {
      columns: columns.map(encodePile),
      hidden: columns.map((cards) => cards.findLastIndex((card) => !card.faceUp) + 1),
      rows: range(order.length / 10).map((i) => order.slice(i * 10, i * 10 + 10)),
      done: FOUNDATIONS.filter((pile) => piles[pile].length > 0).length,
    },
    next: nextSteps,
    key: ({ columns: all, rows }) =>
      `${rows.length}|${(rows.length > 0 ? all : all.slice().sort()).join("|")}`,
    distance,
    isWon: ({ done }) => done === SETS,
    lane: ({ rows }) => 5 - rows.length,
  };
}

/** Found by trying: these solved the most four-suit deals. */
const COST = { set: 12, hidden: 7, brokenSuit: 3, brokenRun: 4, emptyColumn: 6 };

function distance({ columns, hidden, done }: State) {
  let score = (SETS - done) * COST.set + columns.length * COST.emptyColumn;

  columns.forEach((column, index) => {
    if (column === "") {
      score -= COST.emptyColumn;
      return;
    }
    score += hidden[index] * COST.hidden;
    for (let i = hidden[index] + 1; i < column.length; i++) {
      if (rankAt(column, i - 1) !== rankAt(column, i) + 1) score += COST.brokenRun;
      else if (suitAt(column, i - 1) !== suitAt(column, i)) score += COST.brokenSuit;
    }
  });

  return score;
}

const runStart = (column: string, hidden: number) => {
  let start = column.length - 1;
  while (
    start > hidden &&
    suitAt(column, start - 1) === suitAt(column, start) &&
    rankAt(column, start - 1) === rankAt(column, start) + 1
  ) {
    start--;
  }
  return start;
};

/** Takes off a full run if the column ends in one, and turns over the card beneath. */
function settle(state: State, index: number): State {
  const { columns, hidden } = state;
  let cards = columns[index];
  let { done } = state;
  const start = runStart(cards, hidden[index]);

  if (cards.length - start >= KING) {
    cards = cards.slice(0, cards.length - KING);
    done++;
  }
  const covered = Math.min(hidden[index], Math.max(0, cards.length - 1));
  if (cards === columns[index] && covered === hidden[index]) return state;
  return {
    ...state,
    done,
    columns: replaced(columns, index, cards),
    hidden: replaced(hidden, index, covered),
  };
}

function nextSteps(state: State): Step<State>[] {
  const { columns, hidden, rows } = state;
  const steps: Step<State>[] = [];
  const firstEmpty = columns.indexOf("");

  if (rows.length > 0 && firstEmpty < 0) {
    let next: State = {
      ...state,
      columns: columns.map((column, i) => column + rows[0][i]),
      rows: rows.slice(1),
    };
    for (const i of range(10)) next = settle(next, i);
    steps.push({ state: next, moves: [{ kind: "stock" }] });
  }

  for (const from of range(10)) {
    const cards = columns[from];
    if (!cards) continue;
    const first = runStart(cards, hidden[from]);

    for (const to of range(10)) {
      if (to === from) continue;
      const target = columns[to];
      let start = first;

      if (target === "") {
        if (to !== firstEmpty || start === 0) continue;
      } else {
        const wanted = rankAt(target, target.length - 1) - 1;
        start = first + (rankAt(cards, first) - wanted);
        if (wanted < 0 || start < first || start >= cards.length) continue;
        // Splitting a run only pays when it makes a longer one.
        if (start > first) {
          if (suitAt(target, target.length - 1) !== suitAt(cards, start)) continue;
          const length = target.length - runStart(target, hidden[to]);
          if (length <= start - first) continue;
        }
      }

      const next = replaced(columns, from, cards.slice(0, start));
      next[to] = target + cards.slice(start);
      steps.push({
        state: settle(settle({ ...state, columns: next }, from), to),
        moves: [
          {
            kind: "move",
            from: COLUMNS[from],
            to: COLUMNS[to],
            count: cards.length - start,
          } as Move,
        ],
      });
    }
  }

  return steps;
}
