import {
  type Card,
  createCards,
  faceDown,
  faceUp,
  isStep,
  KING,
  type Move,
  type PileId,
  pileIds,
  range,
  type Rules,
  type Search,
  shuffled,
  type Step,
  SUITS,
  type Table,
  topOf,
  turnTop,
} from "@/lib/solitaire/core";
import { charFor, encodePile, isSpent, rankAt, replaced, suitAt } from "@/lib/solitaire/solver";

export interface KlondikeOptions {
  /** Cards turned over from the stock at a time. */
  draw: 1 | 3;
  /** How often the waste may be turned back over. */
  turns: number;
}

const COLUMNS = pileIds("t", 7);
const FOUNDATIONS = pileIds("f", 4);

const isFoundation = (pile: PileId) => pile[0] === "f";
const isColumn = (pile: PileId) => pile[0] === "t";

export const faceUpCount = (cards: Card[]) =>
  cards.length - (cards.findLastIndex((card) => !card.faceUp) + 1);

export function klondike(options: KlondikeOptions): Rules {
  const { draw, turns } = options;

  const canLift: Rules["canLift"] = ({ piles }, pile, count) => {
    if (pile === "stock" || count < 1 || count > piles[pile].length) return false;
    return isColumn(pile) ? count <= faceUpCount(piles[pile]) : count === 1;
  };

  const isLegal: Rules["isLegal"] = (table, move) => {
    const { piles } = table;
    if (move.kind === "stock") {
      return piles.stock.length > 0 || (piles.waste.length > 0 && table.turns < turns);
    }

    const { from, to, count } = move;
    if (from === to || !piles[from] || !piles[to] || !canLift(table, from, count)) return false;
    const lead = piles[from][piles[from].length - count];

    if (isFoundation(to)) {
      const suit = SUITS[FOUNDATIONS.indexOf(to)];
      return (
        !isFoundation(from) &&
        count === 1 &&
        lead.suit === suit &&
        lead.rank === piles[to].length + 1
      );
    }
    if (!isColumn(to)) return false;

    const top = topOf(piles[to]);
    return top ? top.faceUp && isStep(lead, top) : lead.rank === KING;
  };

  const apply: Rules["apply"] = (table, move) => {
    const { piles } = table;

    if (move.kind === "stock") {
      if (piles.stock.length === 0) {
        const stock = piles.waste.map(faceDown).reverse();
        return { piles: { ...piles, stock, waste: [] }, turns: table.turns + 1 };
      }
      const kept = Math.max(0, piles.stock.length - draw);
      const drawn = piles.stock.slice(kept).reverse().map(faceUp);
      return {
        ...table,
        piles: { ...piles, stock: piles.stock.slice(0, kept), waste: [...piles.waste, ...drawn] },
      };
    }

    const { from, to, count } = move;
    const cut = piles[from].length - count;
    const rest = piles[from].slice(0, cut);
    return {
      ...table,
      piles: {
        ...piles,
        [from]: isColumn(from) ? turnTop(rest) : rest,
        [to]: [...piles[to], ...piles[from].slice(cut)],
      },
    };
  };

  const finishMove = (table: Table): Move | null => {
    const { piles } = table;
    if (COLUMNS.some((pile) => piles[pile].some((card) => !card.faceUp))) return null;

    let best: { move: Move; rank: number } | null = null;
    for (const from of [...COLUMNS, "waste"]) {
      const card = topOf(piles[from]);
      const to = card && FOUNDATIONS[SUITS.indexOf(card.suit)];
      if (!card || !to || piles[to].length !== card.rank - 1) continue;
      if (!best || card.rank < best.rank) {
        best = { move: { kind: "move", from, to, count: 1 }, rank: card.rank };
      }
    }
    if (best) return best.move;
    // Drawing one, every card in the stock comes by in turn.
    return draw === 1 && isLegal(table, { kind: "stock" }) ? { kind: "stock" } : null;
  };

  return {
    piles: ["stock", "waste", ...FOUNDATIONS, ...COLUMNS],
    columns: 7,
    redeals: turns,
    refusal: ({ piles }, pile) =>
      pile === "stock" && piles.waste.length > 0 ? "The waste can't be turned over again." : null,
    spots: [
      { pile: "stock", x: 0 },
      { pile: "waste", x: 1, spread: draw, slot: "none" },
      ...FOUNDATIONS.map((pile, i) => ({ pile, x: 3 + i, slot: SUITS[i] })),
      ...COLUMNS.map((pile, x) => ({ pile, x, row: 1 as const, fan: "down" as const })),
    ],

    deal(seed) {
      const deck = shuffled(createCards(), seed);
      const piles: Table["piles"] = { waste: [] };
      let next = 0;
      for (const pile of FOUNDATIONS) piles[pile] = [];
      COLUMNS.forEach((pile, index) => {
        piles[pile] = turnTop(deck.slice(next, next + index + 1));
        next += index + 1;
      });
      piles.stock = deck.slice(next);
      return { piles, turns: 0 };
    },

    isLegal,
    apply,
    canLift,
    isWon: ({ piles }) => FOUNDATIONS.every((pile) => piles[pile].length === KING),

    targets(table, from, count) {
      const { piles } = table;
      const legal = [...FOUNDATIONS, ...COLUMNS].filter((to) =>
        isLegal(table, { kind: "move", from, to, count }),
      );
      // A run that already starts on the bare table gains nothing from another empty column.
      const idle = isColumn(from) && piles[from].length === count;
      return [
        ...legal.filter((to) => isFoundation(to) || piles[to].length > 0),
        ...legal.filter((to) => isColumn(to) && piles[to].length === 0 && !idle),
      ];
    },

    finishMove,
    search: (table) => searchFrom(table, options) as Search<unknown>,
  };
}

interface State {
  columns: string[];
  /** How many cards at the bottom of each column are face down. */
  hidden: number[];
  /** How many cards each foundation holds. */
  home: number[];
  /** Waste and stock together, in the order they are drawn. */
  talon: string;
  /** How many talon cards are on the waste. */
  drawn: number;
  /** How often the waste can still be turned back over. */
  turns: number;
}

function searchFrom({ piles, turns }: Table, options: KlondikeOptions): Search<State> {
  const { draw } = options;
  const columns = COLUMNS.map((pile) => piles[pile]);
  // Without a limit it never matters, when drawing one, how far the stock has been turned.
  const anyOrder = draw === 1 && options.turns === Infinity;

  return {
    start: {
      columns: columns.map(encodePile),
      hidden: columns.map((cards) => cards.length - faceUpCount(cards)),
      home: FOUNDATIONS.map((pile) => piles[pile].length),
      talon: encodePile([...piles.waste, ...[...piles.stock].reverse()]),
      drawn: piles.waste.length,
      turns: options.turns - turns,
    },
    next: (state) => nextSteps(state, draw, anyOrder),
    key: (state) =>
      `${state.columns.slice().sort().join("|")}|${state.home.join()}|${
        anyOrder ? "" : `${state.drawn}|${state.turns}`
      }`,
    // Face-down cards weigh most, then cards still in the stock and waste.
    distance({ hidden, home, talon }) {
      const covered = hidden.reduce((sum, count) => sum + count, 0);
      const finished = home.reduce((sum, count) => sum + count, 0);
      return covered * 6 + talon.length * 2 + (SUITS.length * KING - finished) * 3;
    },
    isWon: ({ home }) => home.every((count) => count === KING),
  };
}

function fits(suit: number, rank: number, column: string) {
  const top = column.length - 1;
  if (top < 0) return rank === KING - 1;
  return rankAt(column, top) === rank + 1 && (suitAt(column, top) + suit) % 2 === 1;
}

/** Takes the cards from `start` up off a column, turning over the card beneath them. */
function lift({ columns, hidden }: State, from: number, start: number) {
  return {
    columns: replaced(columns, from, columns[from].slice(0, start)),
    hidden: start > 0 && start === hidden[from] ? replaced(hidden, from, hidden[from] - 1) : hidden,
  };
}

/** Every talon card that can be brought to the top of the waste, with the draws that takes. */
function reachableTalon({ talon, drawn, turns }: State, draw: number) {
  const reachable = new Map<number, { moves: Move[]; turns: number }>();
  const moves: Move[] = [];
  let top = drawn;
  let left = turns;

  const visit = () => {
    if (top > 0 && !reachable.has(top - 1)) {
      reachable.set(top - 1, { moves: moves.slice(), turns: left });
    }
  };

  visit();
  for (let pass = 0; pass < 2; pass++) {
    while (top < talon.length) {
      top = Math.min(top + draw, talon.length);
      moves.push({ kind: "stock" });
      visit();
    }
    if (left === 0) break;
    moves.push({ kind: "stock" });
    left--;
    top = 0;
  }

  return reachable;
}

const move = (from: PileId, to: PileId, count = 1): Move => ({ kind: "move", from, to, count });

/** The steps worth trying. One that can only help is returned on its own. */
function nextSteps(state: State, draw: number, anyOrder: boolean): Step<State>[] {
  const { columns, hidden, home, talon } = state;
  const steps: Step<State>[] = [];
  const firstEmpty = columns.indexOf("");

  // Column to foundation
  for (const from of range(7)) {
    const top = columns[from].length - 1;
    if (top < 0) continue;

    const suit = suitAt(columns[from], top);
    const rank = rankAt(columns[from], top);
    if (home[suit] !== rank) continue;

    const step: Step<State> = {
      state: { ...state, ...lift(state, from, top), home: replaced(home, suit, rank + 1) },
      moves: [move(COLUMNS[from], FOUNDATIONS[suit])],
    };
    if (isSpent(suit, rank, home)) return [step];
    steps.push(step);
  }

  // Waste to foundation or column
  for (const [index, { moves: draws, turns }] of reachableTalon(state, draw)) {
    const suit = suitAt(talon, index);
    const rank = rankAt(talon, index);
    const rest: State = {
      ...state,
      talon: talon.slice(0, index) + talon.slice(index + 1),
      drawn: index,
      turns,
    };

    if (home[suit] === rank) {
      const step: Step<State> = {
        state: { ...rest, home: replaced(home, suit, rank + 1) },
        moves: [...draws, move("waste", FOUNDATIONS[suit])],
      };
      // Otherwise reaching the card costs something, or changes which others can be reached.
      if (anyOrder && isSpent(suit, rank, home)) return [step];
      steps.push(step);
    }

    for (const to of range(7)) {
      if (!fits(suit, rank, columns[to]) || (columns[to] === "" && to !== firstEmpty)) continue;
      steps.push({
        state: { ...rest, columns: replaced(columns, to, columns[to] + talon[index]) },
        moves: [...draws, move("waste", COLUMNS[to])],
      });
    }
  }

  // Column to column
  for (const from of range(7)) {
    const pile = columns[from];

    for (let start = hidden[from]; start < pile.length; start++) {
      // Splitting a run only pays when the card it uncovers can go home.
      const splits = start > hidden[from];
      if (splits && home[suitAt(pile, start - 1)] !== rankAt(pile, start - 1)) continue;

      for (const to of range(7)) {
        if (to === from || !fits(suitAt(pile, start), rankAt(pile, start), columns[to])) continue;
        if (columns[to] === "" && (to !== firstEmpty || start === 0)) continue;

        const lifted = lift(state, from, start);
        steps.push({
          state: {
            ...state,
            hidden: lifted.hidden,
            columns: replaced(lifted.columns, to, columns[to] + pile.slice(start)),
          },
          moves: [move(COLUMNS[from], COLUMNS[to], pile.length - start)],
        });
      }
    }
  }

  // Foundation back to a column, for the card that needs somewhere to sit
  for (const suit of range(4)) {
    const rank = home[suit] - 1;
    if (rank < 0 || isSpent(suit, rank, home)) continue;

    for (const to of range(7)) {
      if (columns[to] === "" || !fits(suit, rank, columns[to])) continue;
      steps.push({
        state: {
          ...state,
          home: replaced(home, suit, rank),
          columns: replaced(columns, to, columns[to] + charFor(suit, rank)),
        },
        moves: [move(FOUNDATIONS[suit], COLUMNS[to])],
      });
    }
  }

  return steps;
}
