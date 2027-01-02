import {
  type Card,
  createCards,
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
} from "@/lib/solitaire/core";
import { encodePile, isSpent, rankAt, replaced, suitAt } from "@/lib/solitaire/solver";

export interface FreecellOptions {
  /** How many free cells there are, 0 to 4. */
  cells: number;
}

const COLUMNS = pileIds("t", 8);
const FOUNDATIONS = pileIds("f", 4);

const isFoundation = (pile: PileId) => pile[0] === "f";
const isColumn = (pile: PileId) => pile[0] === "t";
const isCell = (pile: PileId) => pile[0] === "c";

/** How many cards at the top of a column follow on from each other. */
function runLength(cards: Card[]) {
  let count = Math.min(1, cards.length);
  while (
    count < cards.length &&
    isStep(cards[cards.length - count], cards[cards.length - count - 1])
  ) {
    count++;
  }
  return count;
}

export function freecell({ cells }: FreecellOptions): Rules {
  const cellPiles = pileIds("c", cells);

  /**
   * Cards move one at a time. A run is a shortcut for parking its cards in free cells and empty
   * columns on the way, so the space there is limits how long it can be.
   */
  const capacity = ({ piles }: Table, to: PileId) => {
    const freeCells = cellPiles.filter((pile) => piles[pile].length === 0).length;
    const freeColumns = COLUMNS.filter((pile) => pile !== to && piles[pile].length === 0).length;
    return (freeCells + 1) * 2 ** freeColumns;
  };

  const canLift: Rules["canLift"] = ({ piles }, pile, count) =>
    !isFoundation(pile) && count >= 1 && count <= runLength(piles[pile]);

  const isLegal: Rules["isLegal"] = (table, move) => {
    if (move.kind === "stock") return false;
    const { piles } = table;
    const { from, to, count } = move;
    if (from === to || !piles[from] || !piles[to] || !canLift(table, from, count)) return false;

    const lead = piles[from][piles[from].length - count];
    const top = topOf(piles[to]);
    if (isCell(to)) return count === 1 && !top;
    if (isFoundation(to)) {
      return (
        count === 1 &&
        lead.suit === SUITS[FOUNDATIONS.indexOf(to)] &&
        lead.rank === piles[to].length + 1
      );
    }
    return (!top || isStep(lead, top)) && count <= capacity(table, to);
  };

  const finishMove = ({ piles }: Table): Move | null => {
    for (const from of [...COLUMNS, ...cellPiles]) {
      const card = topOf(piles[from]);
      const to = card && FOUNDATIONS[SUITS.indexOf(card.suit)];
      if (card && to && piles[to].length === card.rank - 1) {
        return { kind: "move", from, to, count: 1 };
      }
    }
    return null;
  };

  return {
    piles: [...cellPiles, ...FOUNDATIONS, ...COLUMNS],
    columns: 8,
    spots: [
      ...cellPiles.map((pile, x) => ({ pile, x })),
      ...FOUNDATIONS.map((pile, i) => ({ pile, x: 4 + i, slot: SUITS[i] })),
      ...COLUMNS.map((pile, x) => ({ pile, x, row: 1 as const, fan: "down" as const })),
    ],

    deal(seed) {
      const deck = shuffled(createCards(), seed).map(faceUp);
      const piles: Table["piles"] = {};
      for (const pile of [...cellPiles, ...FOUNDATIONS]) piles[pile] = [];
      COLUMNS.forEach((pile, x) => {
        piles[pile] = deck.filter((_, index) => index % COLUMNS.length === x);
      });
      return { piles, turns: 0 };
    },

    isLegal,
    canLift,
    isWon: ({ piles }) => FOUNDATIONS.every((pile) => piles[pile].length === KING),

    apply(table, move) {
      if (move.kind === "stock") return table;
      const { piles } = table;
      const cut = piles[move.from].length - move.count;
      return {
        ...table,
        piles: {
          ...piles,
          [move.from]: piles[move.from].slice(0, cut),
          [move.to]: [...piles[move.to], ...piles[move.from].slice(cut)],
        },
      };
    },

    targets(table, from, count) {
      const { piles } = table;
      const legal = [...FOUNDATIONS, ...COLUMNS, ...cellPiles].filter((to) =>
        isLegal(table, { kind: "move", from, to, count }),
      );
      const idle = isColumn(from) && piles[from].length === count;
      return [
        ...legal.filter((to) => isFoundation(to) || (isColumn(to) && piles[to].length > 0)),
        ...legal.filter((to) => isColumn(to) && piles[to].length === 0 && !idle),
        ...legal.filter((to) => isCell(to) && !isCell(from)),
      ];
    },

    finishMove,

    refusal(table, pile, count) {
      const lead = table.piles[pile][table.piles[pile].length - count];
      const fits = COLUMNS.filter((to) => {
        const top = topOf(table.piles[to]);
        return to !== pile && (!top || isStep(lead, top));
      });
      const most = Math.max(0, ...fits.map((to) => capacity(table, to)));
      if (fits.length === 0 || count <= most) return null;
      return `Only ${most === 1 ? "1 card" : `${most} cards`} can move at once with the space you have. Empty a cell or a column first.`;
    },

    search: (table) => searchFrom(table, cellPiles) as Search<unknown>,
  };
}

interface State {
  columns: string[];
  /** One character per free cell, or nothing for an empty one. */
  cells: string[];
  home: number[];
}

const follows = (suit: number, rank: number, column: string) => {
  const top = column.length - 1;
  return top >= 0 && rankAt(column, top) === rank + 1 && (suitAt(column, top) + suit) % 2 === 1;
};

function searchFrom({ piles }: Table, cellPiles: PileId[]): Search<State> {
  return {
    start: {
      columns: COLUMNS.map((pile) => encodePile(piles[pile])),
      cells: cellPiles.map((pile) => encodePile(piles[pile])),
      home: FOUNDATIONS.map((pile) => piles[pile].length),
    },
    next: (state) => nextSteps(state, cellPiles),
    key: ({ columns, cells, home }) =>
      `${columns.slice().sort().join("|")}|${cells.slice().sort().join("")}|${home.join()}`,
    distance({ columns, cells, home }) {
      let score = (SUITS.length * KING - home.reduce((sum, count) => sum + count, 0)) * 3;
      for (const cell of cells) if (cell) score += 2;

      for (const column of columns) {
        let lowest = KING;
        for (let i = 0; i < column.length; i++) {
          const rank = rankAt(column, i);
          // This card has to get out of the way of a lower one beneath it.
          if (rank > lowest) score += 2;
          else lowest = rank;
          if (i > 0 && !follows(suitAt(column, i), rank, column.slice(0, i))) score += 1;
          // The next card of each suit counts for every card on top of it.
          if (home[suitAt(column, i)] === rank) score += (column.length - 1 - i) * 2;
        }
      }
      return score;
    },
    isWon: ({ home }) => home.every((count) => count === KING),
  };
}

const move = (from: PileId, to: PileId, count = 1): Move => ({ kind: "move", from, to, count });

function nextSteps(state: State, cellPiles: PileId[]): Step<State>[] {
  const { columns, cells, home } = state;
  const steps: Step<State>[] = [];
  const firstEmpty = columns.indexOf("");
  const freeCell = cells.indexOf("");
  const freeCells = cells.filter((cell) => !cell).length;
  const freeColumns = columns.filter((column) => !column).length;

  const sources = [
    ...columns.map((cards, i) => ({
      pile: COLUMNS[i],
      cards,
      rest: () => ({ columns: replaced(columns, i, cards.slice(0, -1)) }),
    })),
    ...cells.map((cards, i) => ({
      pile: cellPiles[i],
      cards,
      rest: () => ({ cells: replaced(cells, i, "") }),
    })),
  ];

  for (const { pile, cards, rest } of sources) {
    if (!cards) continue;
    const suit = suitAt(cards, cards.length - 1);
    const rank = rankAt(cards, cards.length - 1);
    if (home[suit] !== rank) continue;
    const step = {
      state: { ...state, ...rest(), home: replaced(home, suit, rank + 1) },
      moves: [move(pile, FOUNDATIONS[suit])],
    };
    if (isSpent(suit, rank, home)) return [step];
    steps.push(step);
  }

  for (const from of range(8)) {
    const cards = columns[from];
    if (!cards) continue;
    let run = 1;
    while (
      run < cards.length &&
      follows(
        suitAt(cards, cards.length - run),
        rankAt(cards, cards.length - run),
        cards.slice(0, cards.length - run),
      )
    ) {
      run++;
    }

    for (let count = 1; count <= run; count++) {
      const start = cards.length - count;
      const suit = suitAt(cards, start);
      const rank = rankAt(cards, start);

      for (const to of range(8)) {
        const intoEmpty = columns[to] === "";
        if (to === from) continue;
        if (intoEmpty ? to !== firstEmpty || start === 0 : !follows(suit, rank, columns[to]))
          continue;
        if (count > (freeCells + 1) * 2 ** (freeColumns - (intoEmpty ? 1 : 0))) continue;
        const next = replaced(columns, from, cards.slice(0, start));
        next[to] = columns[to] + cards.slice(start);
        steps.push({
          state: { ...state, columns: next },
          moves: [move(COLUMNS[from], COLUMNS[to], count)],
        });
      }
    }

    if (freeCell >= 0) {
      steps.push({
        state: {
          ...state,
          columns: replaced(columns, from, cards.slice(0, -1)),
          cells: replaced(cells, freeCell, cards[cards.length - 1]),
        },
        moves: [move(COLUMNS[from], cellPiles[freeCell])],
      });
    }
  }

  cells.forEach((card, from) => {
    if (!card) return;
    for (const to of range(8)) {
      const allowed =
        columns[to] === ""
          ? to === firstEmpty
          : follows(suitAt(card, 0), rankAt(card, 0), columns[to]);
      if (!allowed) continue;
      steps.push({
        state: {
          ...state,
          columns: replaced(columns, to, columns[to] + card),
          cells: replaced(cells, from, ""),
        },
        moves: [move(cellPiles[from], COLUMNS[to])],
      });
    }
  });

  return steps;
}
