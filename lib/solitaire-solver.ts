/**
 * Looks for a way to win a Klondike position, knowing where every card is.
 *
 * A line it returns is proof that the position can be won. Null only means that no win turned up
 * within the budget.
 */

import {
  deal,
  faceUpCount,
  randomSeed,
  SUITS,
  TABLEAU_COLUMNS,
  type Card,
  type DrawCount,
  type Game,
  type Move,
  type PileRef,
} from "@/lib/solitaire";

/** Positions to look at before giving up. Counted, not timed, so that results are repeatable. */
const SEARCH_BUDGET = 8000;

const RANKS = 13;
const FIRST_CHAR = 48;

/**
 * Piles are strings with one character per card, top card last. Nothing is changed in place, so
 * positions share their piles, and joining them gives a key that recognises a position seen before.
 */
interface Position {
  columns: string[];
  /** How many cards at the bottom of each column are face down. */
  hidden: number[];
  /** How many cards each foundation holds, in `SUITS` order. */
  home: number[];
  /** Waste and stock together, in the order they are drawn. */
  talon: string;
  /** How many talon cards are on the waste. */
  drawn: number;
}

interface Step {
  position: Position;
  /** The moves that lead here from the previous step. */
  moves: Move[];
}

interface Node extends Step {
  previous: Node | null;
}

const encode = (card: Card) =>
  String.fromCharCode(FIRST_CHAR + SUITS.indexOf(card.suit) * RANKS + card.rank - 1);

/** Suit as an index in `SUITS`, where neighbours differ in colour. */
const suitAt = (pile: string, index: number) =>
  Math.floor((pile.charCodeAt(index) - FIRST_CHAR) / RANKS);

/** 0 (ace) to 12 (king), which is also how many cards its foundation needs before it. */
const rankAt = (pile: string, index: number) => (pile.charCodeAt(index) - FIRST_CHAR) % RANKS;

function replaced<T>(list: T[], index: number, value: T) {
  const copy = list.slice();
  copy[index] = value;
  return copy;
}

function toPosition(game: Game): Position {
  return {
    columns: game.tableau.map((column) => column.map(encode).join("")),
    hidden: game.tableau.map((column) => column.length - faceUpCount(column)),
    home: game.foundations.map((pile) => pile.length),
    talon: [...game.waste, ...[...game.stock].reverse()].map(encode).join(""),
    drawn: game.waste.length,
  };
}

/** Columns are interchangeable, and when drawing one it never matters how far the stock is turned. */
const keyOf = ({ columns, home, drawn }: Position, draw: DrawCount) =>
  `${columns.slice().sort().join("|")}|${home.join()}|${draw === 1 ? "" : drawn}`;

/** Lower is nearer to a win: face-down cards weigh most, then cards still in the stock and waste. */
function distance({ hidden, home, talon }: Position) {
  const covered = hidden.reduce((sum, count) => sum + count, 0);
  const finished = home.reduce((sum, count) => sum + count, 0);

  return covered * 6 + talon.length * 2 + (SUITS.length * RANKS - finished) * 3;
}

function fits(suit: number, rank: number, column: string) {
  const top = column.length - 1;
  if (top < 0) return rank === RANKS - 1;

  return rankAt(column, top) === rank + 1 && (suitAt(column, top) + suit) % 2 === 1;
}

/** No card left in play could still need this one to sit on, so sending it home costs nothing. */
const isSpent = (suit: number, rank: number, home: number[]) =>
  rank <= 1 || Math.min(home[(suit + 1) % 4], home[(suit + 3) % 4]) >= rank;

/** Takes the cards from `start` up off a column, turning over the card beneath them. */
function lift({ columns, hidden }: Position, from: number, start: number) {
  return {
    columns: replaced(columns, from, columns[from].slice(0, start)),
    hidden: start > 0 && start === hidden[from] ? replaced(hidden, from, hidden[from] - 1) : hidden,
  };
}

/** Every talon card that can be brought to the top of the waste, with the draws that takes. */
function reachableTalon({ talon, drawn }: Position, draw: DrawCount) {
  const reachable = new Map<number, Move[]>();
  const moves: Move[] = [];
  let top = drawn;

  const visit = () => {
    if (top > 0 && !reachable.has(top - 1)) reachable.set(top - 1, moves.slice());
  };

  visit();
  for (let pass = 0; pass < 2; pass++) {
    while (top < talon.length) {
      top = Math.min(top + draw, talon.length);
      moves.push({ kind: "draw", count: draw });
      visit();
    }
    moves.push({ kind: "recycle" });
    top = 0;
  }

  return reachable;
}

const move = (from: PileRef, to: PileRef, count = 1): Move => ({ kind: "move", from, to, count });
const WASTE: PileRef = { type: "waste" };
const column = (index: number): PileRef => ({ type: "tableau", index });
const foundation = (index: number): PileRef => ({ type: "foundation", index });

/** The steps worth trying from a position. A move that can only help is returned on its own. */
function nextSteps(position: Position, draw: DrawCount): Step[] {
  const { columns, hidden, home, talon } = position;
  const steps: Step[] = [];
  const firstEmpty = columns.indexOf("");

  // Column to foundation
  for (let from = 0; from < TABLEAU_COLUMNS; from++) {
    const top = columns[from].length - 1;
    if (top < 0) continue;

    const suit = suitAt(columns[from], top);
    const rank = rankAt(columns[from], top);
    if (home[suit] !== rank) continue;

    const step: Step = {
      position: {
        ...position,
        ...lift(position, from, top),
        home: replaced(home, suit, rank + 1),
      },
      moves: [move(column(from), foundation(suit))],
    };
    if (isSpent(suit, rank, home)) return [step];
    steps.push(step);
  }

  // Waste to foundation or column
  for (const [index, draws] of reachableTalon(position, draw)) {
    const suit = suitAt(talon, index);
    const rank = rankAt(talon, index);
    const rest: Position = {
      ...position,
      talon: talon.slice(0, index) + talon.slice(index + 1),
      drawn: index,
    };

    if (home[suit] === rank) {
      const step: Step = {
        position: { ...rest, home: replaced(home, suit, rank + 1) },
        moves: [...draws, move(WASTE, foundation(suit))],
      };
      // Drawing three, taking a card changes which others can be reached, so it is never free.
      if (draw === 1 && isSpent(suit, rank, home)) return [step];
      steps.push(step);
    }

    for (let to = 0; to < TABLEAU_COLUMNS; to++) {
      if (!fits(suit, rank, columns[to]) || (columns[to] === "" && to !== firstEmpty)) continue;
      steps.push({
        position: { ...rest, columns: replaced(columns, to, columns[to] + talon[index]) },
        moves: [...draws, move(WASTE, column(to))],
      });
    }
  }

  // Column to column
  for (let from = 0; from < TABLEAU_COLUMNS; from++) {
    const pile = columns[from];

    for (let start = hidden[from]; start < pile.length; start++) {
      // Splitting a run only pays when the card it uncovers can go home.
      const splits = start > hidden[from];
      if (splits && home[suitAt(pile, start - 1)] !== rankAt(pile, start - 1)) continue;

      for (let to = 0; to < TABLEAU_COLUMNS; to++) {
        if (to === from || !fits(suitAt(pile, start), rankAt(pile, start), columns[to])) continue;
        if (columns[to] === "" && (to !== firstEmpty || start === 0)) continue;

        const lifted = lift(position, from, start);
        steps.push({
          position: {
            ...position,
            hidden: lifted.hidden,
            columns: replaced(lifted.columns, to, columns[to] + pile.slice(start)),
          },
          moves: [move(column(from), column(to), pile.length - start)],
        });
      }
    }
  }

  // Foundation back to a column, for the card that needs somewhere to sit
  for (let suit = 0; suit < SUITS.length; suit++) {
    const rank = home[suit] - 1;
    if (rank < 0 || isSpent(suit, rank, home)) continue;

    for (let to = 0; to < TABLEAU_COLUMNS; to++) {
      if (columns[to] === "" || !fits(suit, rank, columns[to])) continue;
      const card = String.fromCharCode(FIRST_CHAR + suit * RANKS + rank);
      steps.push({
        position: {
          ...position,
          home: replaced(home, suit, rank),
          columns: replaced(columns, to, columns[to] + card),
        },
        moves: [move(foundation(suit), column(to))],
      });
    }
  }

  return steps;
}

/** The moves that win from here, or null when none were found. */
export function solve(game: Game, draw: DrawCount): Move[] | null {
  const start: Node = { position: toPosition(game), moves: [], previous: null };
  const seen = new Set([keyOf(start.position, draw)]);
  // Nodes by distance. The newest of the nearest is looked at first.
  const open: Node[][] = [];
  let nearest = distance(start.position);
  open[nearest] = [start];

  for (let visited = 0; visited < SEARCH_BUDGET; visited++) {
    while (nearest < open.length && !open[nearest]?.length) nearest++;
    const node = open[nearest]?.pop();
    if (!node) return null;

    if (node.position.home.every((count) => count === RANKS)) {
      const line: Move[][] = [];
      for (let at: Node | null = node; at; at = at.previous) line.push(at.moves);
      return line.reverse().flat();
    }

    for (const step of nextSteps(node.position, draw)) {
      const key = keyOf(step.position, draw);
      if (seen.has(key)) continue;
      seen.add(key);

      const score = distance(step.position);
      (open[score] ??= []).push({ ...step, previous: node });
      nearest = Math.min(nearest, score);
    }
  }

  return null;
}

/** Shuffles until a deal turns up that the solver has won, and returns it with the winning moves. */
export function dealWinnable(draw: DrawCount): { seed: number; line: Move[] } {
  for (;;) {
    const seed = randomSeed();
    const line = solve(deal(seed), draw);
    if (line) return { seed, line };
  }
}

/**
 * How many moves to undo to get back to a position that can be won, given every position so far.
 * Null when not even the first one can.
 */
export function undosToWinnable(states: Game[], draw: DrawCount): number | null {
  if (!solve(states[0], draw)) return null;

  // Every position before a winnable one is winnable too, so the turning point can be bisected.
  let winnable = 0;
  let lost = states.length;
  while (lost - winnable > 1) {
    const middle = Math.floor((winnable + lost) / 2);
    if (solve(states[middle], draw)) winnable = middle;
    else lost = middle;
  }

  return states.length - 1 - winnable;
}
