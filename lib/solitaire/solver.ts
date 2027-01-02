/**
 * Looks for a way to win, knowing where every card is. Each game describes its positions and the
 * steps between them; the search is the same for all.
 *
 * A line it returns is proof that the position can be won. Null only means that no win turned up
 * within the budget.
 */

import { type Card, KING, type Move, type Search, type Step, SUITS } from "@/lib/solitaire/core";

const FIRST_CHAR = 48;

/** Piles are strings with one character per card, so positions can share and compare them. */
export const encodeCard = (card: Pick<Card, "suit" | "rank">) =>
  String.fromCharCode(FIRST_CHAR + SUITS.indexOf(card.suit) * KING + card.rank - 1);
export const encodePile = (cards: Card[]) => cards.map(encodeCard).join("");
export const charFor = (suit: number, rank: number) =>
  String.fromCharCode(FIRST_CHAR + suit * KING + rank);

/** Suit as an index in `SUITS`. An even sum of two of them means the same colour. */
export const suitAt = (pile: string, index: number) =>
  Math.floor((pile.charCodeAt(index) - FIRST_CHAR) / KING);
/** 0 (ace) to 12 (king), which is also how many cards its foundation needs before it. */
export const rankAt = (pile: string, index: number) => (pile.charCodeAt(index) - FIRST_CHAR) % KING;

export function replaced<T>(list: T[], index: number, value: T) {
  const copy = list.slice();
  copy[index] = value;
  return copy;
}

/** No card left in play could still need this one to sit on, so sending it home costs nothing. */
export const isSpent = (suit: number, rank: number, home: number[]) =>
  rank <= 1 || Math.min(home[(suit + 1) % 4], home[(suit + 3) % 4]) >= rank;

interface Node extends Step<unknown> {
  previous: Node | null;
}

export interface Result {
  /** The moves that win, or null when none were found. */
  line: Move[] | null;
  /** How many positions were looked at. */
  visited: number;
}

/**
 * Looks at up to `budget` positions, always going on from the one nearest to a win. A game with
 * lanes has one such queue for each, and they take turns, so that a late stage of the game gets its
 * share of the search however tidy the early ones still look.
 */
export function search(
  { start, next, key, distance, isWon, lane = () => 0 }: Search<unknown>,
  budget: number,
  deadline = Infinity,
): Result {
  const seen = new Set<string>();
  // For each lane, its nodes by distance. The newest of the nearest is looked at first.
  const lanes: { open: Node[][]; nearest: number }[] = [];

  const add = (node: Node) => {
    const id = key(node.state);
    if (seen.has(id)) return;
    seen.add(id);

    const queue = (lanes[lane(node.state)] ??= { open: [], nearest: Infinity });
    const score = distance(node.state);
    (queue.open[score] ??= []).push(node);
    queue.nearest = Math.min(queue.nearest, score);
  };

  const take = (index: number) => {
    const queue = lanes[index];
    if (!queue) return undefined;
    while (queue.nearest < queue.open.length && !queue.open[queue.nearest]?.length) queue.nearest++;
    return queue.open[queue.nearest]?.pop();
  };

  add({ state: start, moves: [], previous: null });

  for (let visited = 0, turn = 0; visited < budget; visited++) {
    if (visited % 256 === 255 && performance.now() > deadline) return { line: null, visited };

    let node: Node | undefined;
    for (let tries = 0; !node && tries < lanes.length; tries++) node = take(turn++ % lanes.length);
    if (!node) return { line: null, visited };

    if (isWon(node.state)) {
      const line: Move[][] = [];
      for (let at: Node | null = node; at; at = at.previous) line.push(at.moves);
      return { line: line.reverse().flat(), visited };
    }

    for (const step of next(node.state)) add({ ...step, previous: node });
  }

  return { line: null, visited: budget };
}
