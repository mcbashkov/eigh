/**
 * What the four solitaire games share: cards, piles, moves, and the log that replays a game.
 * Free of React and the DOM, so that rules can be tested and deals prepared outside the browser.
 */

/** Neighbours in this list differ in colour. */
export const SUITS = ["spades", "hearts", "clubs", "diamonds"] as const;
export const RANK_LABELS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
export const KING = 13;

export type Suit = (typeof SUITS)[number];

export interface Card {
  id: string;
  suit: Suit;
  /** 1 (ace) to 13 (king). */
  rank: number;
  faceUp: boolean;
}

/**
 * "stock", "waste", "done" (cards out of play), or a letter and a number: f0 is the first
 * foundation, t0 the first column, c0 the first free cell, p0 the top of the pyramid.
 */
export type PileId = string;

export interface Table {
  /** The last card of a pile is the top one. */
  piles: Record<PileId, Card[]>;
  /** How often the waste has been turned back over. */
  turns: number;
}

export type Move =
  /** Draw from the stock or, once it is empty, turn the waste back over. */
  | { kind: "stock" }
  /** In Pyramid `to` is the card that `from` is paired with. */
  | { kind: "move"; from: PileId; to: PileId; count: number };

/** Where a pile lies, in card widths from the left and card heights from the top of its row. */
export interface Spot {
  pile: PileId;
  x: number;
  y?: number;
  /** Row 1 starts below row 0 and the gap between them. */
  row?: 0 | 1;
  /** Columns fan down. `spread` piles show that many of their top cards side by side. */
  fan?: "down";
  spread?: number;
  /** Cards dealt in rows of this many lie in as many small steps. */
  bundle?: number;
  /** What an empty pile shows: an outline unless told otherwise. */
  slot?: Suit | "none";
}

export interface Rules {
  /** Every pile, in a fixed order: saved games refer to piles by their place in this list. */
  piles: PileId[];
  spots: Spot[];
  /** How many cards fit side by side. */
  columns: number;
  deal: (seed: number) => Table;
  isLegal: (table: Table, move: Move) => boolean;
  /** The table after a move, which must be legal. */
  apply: (table: Table, move: Move) => Table;
  isWon: (table: Table) => boolean;
  /** Whether the top `count` cards of a pile can be picked up together. */
  canLift: (table: Table, pile: PileId, count: number) => boolean;
  /** Where those cards could go, best first. */
  targets: (table: Table, pile: PileId, count: number) => PileId[];
  /** Cards leave in pairs, so picking one waits for the player to pick its partner. */
  inPairs?: boolean;
  /** How often the waste can be turned back over, where there is a limit. */
  redeals?: number;
  /** Why those cards, or the stock, can't move, where the plain answer wouldn't help. */
  refusal?: (table: Table, pile: PileId, count: number) => string | null;
  /** The next move of a game that plays itself out, if this one does. */
  finishMove?: (table: Table) => Move | null;
  search: (table: Table) => Search<unknown>;
}

/** A position as the solver sees it. See `solver.ts`. */
export interface Search<State> {
  start: State;
  next: (state: State) => Step<State>[];
  key: (state: State) => string;
  /** Lower is nearer to a win. A whole number, never negative. */
  distance: (state: State) => number;
  isWon: (state: State) => boolean;
  /** Which stage of the game a position belongs to, from 0, if the search should tell them apart. */
  lane?: (state: State) => number;
}

export interface Step<State> {
  state: State;
  /** The moves that lead here from the position before. */
  moves: Move[];
}

export const isRed = (suit: Suit) => suit === "hearts" || suit === "diamonds";

const RANK_NAMES: Record<number, string> = { 1: "Ace", 11: "Jack", 12: "Queen", 13: "King" };

export const cardName = (card: Pick<Card, "suit" | "rank">) =>
  `${RANK_NAMES[card.rank] ?? card.rank} of ${card.suit}`;

export const range = (length: number) => Array.from({ length }, (_, index) => index);
export const pileIds = (letter: string, count: number): PileId[] =>
  range(count).map((index) => `${letter}${index}`);

export const topOf = (pile: Card[]): Card | undefined => pile[pile.length - 1];
export const faceUp = (card: Card): Card => (card.faceUp ? card : { ...card, faceUp: true });
export const faceDown = (card: Card): Card => (card.faceUp ? { ...card, faceUp: false } : card);

/** Turns over the top card of a pile, where there is one. */
export const turnTop = (pile: Card[]) =>
  pile.map((c, i) => (i === pile.length - 1 ? faceUp(c) : c));

export const isStep = (upper: Card, lower: Card) =>
  isRed(upper.suit) !== isRed(lower.suit) && lower.rank === upper.rank + 1;

/** Small seeded generator (mulberry32) so a deal can be repeated from its seed. */
export function createRandom(seed: number) {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One pack for each list of suits, in order. */
export function createCards(packs: readonly (readonly Suit[])[] = [SUITS]): Card[] {
  return packs.flatMap((suits, pack) =>
    suits.flatMap((suit, place) =>
      RANK_LABELS.map((_, index) => ({
        id: packs.length === 1 ? `${suit}-${index + 1}` : `${suit}-${index + 1}-${pack}${place}`,
        suit,
        rank: index + 1,
        faceUp: false,
      })),
    ),
  );
}

export function shuffled(cards: Card[], seed: number) {
  const deck = cards.slice();
  const random = createRandom(seed);

  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }

  return deck;
}

export const currentTable = (tables: Table[]) => tables[tables.length - 1];

export const isSameMove = (a: Move, b: Move) =>
  a.kind === "move" && b.kind === "move"
    ? a.from === b.from && a.to === b.to && a.count === b.count
    : a.kind === b.kind;

/** Every position of a game from its first one, or null if the log breaks a rule. */
export function replay(rules: Rules, seed: number, log: Move[]): Table[] | null {
  const tables = [rules.deal(seed)];

  for (const move of log) {
    const table = tables[tables.length - 1];
    if (!rules.isLegal(table, move)) return null;
    tables.push(rules.apply(table, move));
  }

  return tables;
}

const STOCK = ".";
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const COUNT_BASE = 48;

/**
 * Writes moves as short text: a dot for the stock, or a letter for each of the two piles and then
 * the number of cards when it is more than one. Repeats of the dot are counted in the same way.
 */
export function encodeMoves({ piles }: Rules, moves: Move[]) {
  let text = "";

  for (let i = 0; i < moves.length; i++) {
    const move = moves[i];
    let count = 1;
    if (move.kind === "stock") {
      while (count < 9 && moves[i + 1]?.kind === "stock") {
        count++;
        i++;
      }
      text += STOCK;
    } else {
      count = move.count;
      text += LETTERS[piles.indexOf(move.from)] + LETTERS[piles.indexOf(move.to)];
    }
    if (count > 1) text += String.fromCharCode(COUNT_BASE + count);
  }

  return text;
}

/** Reads what `encodeMoves` wrote, or returns null for anything else. */
export function decodeMoves({ piles }: Rules, text: string): Move[] | null {
  const moves: Move[] = [];
  let at = 0;

  const readCount = () => {
    const count = text.charCodeAt(at) - COUNT_BASE;
    if (!(count > 1 && count <= KING)) return 1;
    at++;
    return count;
  };

  while (at < text.length) {
    if (text[at] === STOCK) {
      at++;
      for (let count = readCount(); count > 0; count--) moves.push({ kind: "stock" });
      continue;
    }

    const from = piles[LETTERS.indexOf(text[at])];
    const to = piles[LETTERS.indexOf(text[at + 1] ?? STOCK)];
    if (!from || !to) return null;
    at += 2;
    moves.push({ kind: "move", from, to, count: readCount() });
  }

  return moves;
}

/** Ids of the cards that lie in a different pile in `after` than in `before`. */
export function movedCardIds(before: Table, after: Table): string[] {
  const places = new Map<string, PileId>();
  for (const [pile, cards] of Object.entries(before.piles)) {
    for (const card of cards) places.set(card.id, pile);
  }

  return Object.entries(after.piles).flatMap(([pile, cards]) =>
    cards.filter((card) => places.get(card.id) !== pile).map((card) => card.id),
  );
}
