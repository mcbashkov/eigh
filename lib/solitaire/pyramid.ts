import {
  cardName,
  createCards,
  faceDown,
  faceUp,
  KING,
  type Move,
  type PileId,
  pileIds,
  range,
  RANK_LABELS,
  type Rules,
  type Search,
  shuffled,
  type Spot,
  type Step,
  type Table,
  topOf,
} from "@/lib/solitaire/core";
import { encodePile, rankAt } from "@/lib/solitaire/solver";

export interface PyramidOptions {
  /** How often the waste may be turned back over. */
  turns: number;
}

const ROWS = 7;
const PYRAMID = pileIds("p", (ROWS * (ROWS + 1)) / 2);
const ROW_OF = PYRAMID.map((_, index) => Math.floor((Math.sqrt(8 * index + 1) - 1) / 2));
/** The two cards that lie on each pyramid card. */
const COVERS = PYRAMID.map((_, index) =>
  ROW_OF[index] < ROWS - 1 ? [index + ROW_OF[index] + 1, index + ROW_OF[index] + 2] : [],
);
const COVER_PILES = Object.fromEntries(
  PYRAMID.map((pile, index) => [pile, COVERS[index].map((cover) => PYRAMID[cover])]),
);

export function pyramid(options: PyramidOptions): Rules {
  const { turns } = options;

  const canLift: Rules["canLift"] = ({ piles }, pile, count) =>
    count === 1 &&
    (pile === "waste" || pile in COVER_PILES) &&
    piles[pile].length > 0 &&
    (pile === "waste" || COVER_PILES[pile].every((cover) => piles[cover].length === 0));

  const isLegal: Rules["isLegal"] = (table, move) => {
    const { piles } = table;
    if (move.kind === "stock") {
      return piles.stock.length > 0 || (piles.waste.length > 0 && table.turns < turns);
    }

    const { from, to } = move;
    if (from === to || !piles[from] || !piles[to] || !canLift(table, from, move.count))
      return false;
    const rank = topOf(piles[from])!.rank;
    if (to === "done") return rank === KING;
    return canLift(table, to, 1) && rank + topOf(piles[to])!.rank === KING;
  };

  return {
    piles: ["stock", "waste", "done", ...PYRAMID],
    columns: 7,
    inPairs: true,
    redeals: turns,
    refusal({ piles }, pile) {
      if (pile === "stock") {
        return piles.waste.length > 0 ? "The waste can't be turned over again." : null;
      }
      const card = topOf(piles[pile])!;
      const partner = RANK_LABELS[KING - card.rank - 1];
      return `The ${cardName(card)} needs ${partner === "A" || partner === "8" ? "an" : "a"} ${partner}, and none is free right now.`;
    },
    spots: [
      { pile: "stock", x: 0 },
      { pile: "waste", x: 1 },
      { pile: "done", x: 6 },
      ...PYRAMID.map((pile, index): Spot => {
        const row = ROW_OF[index];
        const place = index - (row * (row + 1)) / 2;
        return { pile, x: (ROWS - 1 - row) / 2 + place, y: row * 0.5, slot: "none" };
      }),
    ],

    deal(seed) {
      const deck = shuffled(createCards(), seed);
      const piles: Table["piles"] = { waste: [], done: [] };
      PYRAMID.forEach((pile, index) => (piles[pile] = [faceUp(deck[index])]));
      piles.stock = deck.slice(PYRAMID.length);
      return { piles, turns: 0 };
    },

    isLegal,
    canLift,
    isWon: ({ piles }) => piles.p0.length === 0,

    apply(table, move) {
      const { piles } = table;

      if (move.kind === "stock") {
        if (piles.stock.length === 0) {
          const stock = piles.waste.map(faceDown).reverse();
          return { piles: { ...piles, stock, waste: [] }, turns: table.turns + 1 };
        }
        const drawn = faceUp(piles.stock[piles.stock.length - 1]);
        return {
          ...table,
          piles: { ...piles, stock: piles.stock.slice(0, -1), waste: [...piles.waste, drawn] },
        };
      }

      const pair = move.to === "done" ? [move.from] : [move.from, move.to];
      const next: Table["piles"] = {
        ...piles,
        done: [...piles.done, ...pair.map((pile) => topOf(piles[pile])!)],
      };
      for (const pile of pair) next[pile] = piles[pile].slice(0, -1);
      return { ...table, piles: next };
    },

    targets: (table, from, count) =>
      ["done", "waste", ...PYRAMID].filter((to) =>
        isLegal(table, { kind: "move", from, to, count }),
      ),

    search: (table) => searchFrom(table, options) as Search<unknown>,
  };
}

interface State {
  /** One bit for each pyramid card that is still there. */
  pyramid: number;
  /** One bit for each card still in the stock or waste, in the order they are drawn. */
  talon: number;
  /** How many of those places have been drawn from. */
  drawn: number;
  /** How often the waste can still be turned back over. */
  turns: number;
}

const bits = (value: number) => {
  let count = 0;
  for (let rest = value; rest; rest &= rest - 1) count++;
  return count;
};

const maskOf = (places: number[]) => places.reduce((mask, place) => mask | (1 << place), 0);
const COVER_BITS = COVERS.map(maskOf);

/** Everything that lies on a card, directly or not. */
const ABOVE: number[] = [];
for (const index of range(PYRAMID.length).reverse()) {
  ABOVE[index] = COVERS[index].reduce((mask, cover) => mask | ABOVE[cover], COVER_BITS[index]);
}

function searchFrom({ piles, turns }: Table, options: PyramidOptions): Search<State> {
  const drawOrder = encodePile([...piles.waste, ...[...piles.stock].reverse()]);
  const talonRank = range(drawOrder.length).map((i) => rankAt(drawOrder, i));
  const pyramidRank = PYRAMID.map((pile) => (piles[pile][0]?.rank ?? 0) - 1);
  const size = drawOrder.length;
  const sum = KING - 2;

  // The cards each pyramid card could be paired with. One that lies above or below it is no use:
  // the two are never both uncovered.
  const pyramidPartners = PYRAMID.map((_, a) =>
    maskOf(
      range(PYRAMID.length).filter(
        (b) =>
          pyramidRank[a] + pyramidRank[b] === sum &&
          !(ABOVE[a] & (1 << b)) &&
          !(ABOVE[b] & (1 << a)),
      ),
    ),
  );
  const talonPartners = PYRAMID.map((_, a) =>
    maskOf(range(size).filter((i) => pyramidRank[a] + talonRank[i] === sum)),
  );

  /** A card whose last partner is gone can never leave. */
  const isLost = ({ pyramid: left, talon }: State) => {
    for (let i = 0; i < PYRAMID.length; i++) {
      if (!(left & (1 << i)) || pyramidRank[i] === KING - 1) continue;
      if (!(left & pyramidPartners[i]) && !(talon & talonPartners[i])) return true;
    }
    return false;
  };

  const next = (state: State): Step<State>[] => {
    const steps: Step<State>[] = [];
    const { pyramid: left, talon } = state;
    let waste = state.drawn - 1;
    while (waste >= 0 && !(talon & (1 << waste))) waste--;

    const open = range(PYRAMID.length).filter((i) => left & (1 << i) && !(left & COVER_BITS[i]));
    const take = (
      pyramidCards: number,
      talonCards: number,
      from: PileId,
      to: PileId,
    ): Step<State> => ({
      state: { ...state, pyramid: left & ~pyramidCards, talon: talon & ~talonCards },
      moves: [{ kind: "move", from, to, count: 1 } as Move],
    });

    // A king can always go: nothing else can use it.
    const king = open.find((i) => pyramidRank[i] === KING - 1);
    if (king !== undefined) return [take(1 << king, 0, PYRAMID[king], "done")];
    if (waste >= 0 && talonRank[waste] === KING - 1) return [take(0, 1 << waste, "waste", "done")];

    // Turning over the next card, or the whole waste
    let place = state.drawn;
    while (place < size && !(talon & (1 << place))) place++;
    if (place < size) {
      steps.push({ state: { ...state, drawn: place + 1 }, moves: [{ kind: "stock" }] });
    } else if (talon && state.turns > 0) {
      steps.push({
        state: { ...state, drawn: 0, turns: state.turns - 1 },
        moves: [{ kind: "stock" }],
      });
    }

    for (const a of open) {
      if (waste >= 0 && pyramidRank[a] + talonRank[waste] === sum) {
        steps.push(take(1 << a, 1 << waste, PYRAMID[a], "waste"));
      }
      for (const b of open) {
        if (a < b && pyramidRank[a] + pyramidRank[b] === sum) {
          steps.push(take((1 << a) | (1 << b), 0, PYRAMID[a], PYRAMID[b]));
        }
      }
    }

    return steps.filter((step) => !isLost(step.state));
  };

  return {
    start: {
      pyramid: PYRAMID.reduce((mask, pile, i) => (piles[pile].length ? mask | (1 << i) : mask), 0),
      talon: 2 ** size - 1,
      drawn: piles.waste.length,
      turns: Math.min(options.turns - turns, 9),
    },
    next,
    key: (state) => `${state.pyramid},${state.talon},${state.drawn},${state.turns}`,
    distance: (state) => bits(state.pyramid) * 4 + (Math.min(options.turns, 9) - state.turns) * 2,
    lane: (state) => state.drawn,
    isWon: (state) => state.pyramid === 0,
  };
}
