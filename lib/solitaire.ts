/**
 * Klondike solitaire rules, kept free of React and the DOM so they can be tested on their own.
 *
 * Every pile is an array whose last element is the top card.
 */

export const SUITS = ["spades", "hearts", "clubs", "diamonds"] as const;
export const RANK_LABELS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
export const TABLEAU_COLUMNS = 7;

const RANK_NAMES = ["Ace", "2", "3", "4", "5", "6", "7", "8", "9", "10", "Jack", "Queen", "King"];
const KING = 13;

export type Suit = (typeof SUITS)[number];
export type DrawCount = 1 | 3;

export interface Card {
  id: string;
  suit: Suit;
  /** 1 (ace) to 13 (king). */
  rank: number;
  faceUp: boolean;
}

export type PileRef =
  | { type: "stock" }
  | { type: "waste" }
  /** Foundation `index` only takes `SUITS[index]`. */
  | { type: "foundation"; index: number }
  | { type: "tableau"; index: number };

export type Move =
  | { kind: "draw"; count: DrawCount }
  | { kind: "recycle" }
  | { kind: "move"; from: PileRef; to: PileRef; count: number };

export interface Game {
  stock: Card[];
  waste: Card[];
  foundations: Card[][];
  tableau: Card[][];
}

export const isRed = (suit: Suit) => suit === "hearts" || suit === "diamonds";

export const cardName = (card: Pick<Card, "suit" | "rank">) =>
  `${RANK_NAMES[card.rank - 1]} of ${card.suit}`;

export const pileKey = (ref: PileRef) =>
  ref.type === "foundation" || ref.type === "tableau" ? `${ref.type[0]}${ref.index}` : ref.type;

export const randomSeed = () => Math.floor(Math.random() * 0x7fffffff);

/** Small seeded generator (mulberry32) so a deal can be replayed from its seed. */
function createRandom(seed: number) {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createDeck(): Card[] {
  return SUITS.flatMap((suit) =>
    RANK_LABELS.map((_, index) => ({
      id: `${suit}-${index + 1}`,
      suit,
      rank: index + 1,
      faceUp: false,
    })),
  );
}

export function deal(seed: number): Game {
  const deck = createDeck();
  const random = createRandom(seed);

  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }

  const tableau: Card[][] = [];
  let next = 0;

  for (let column = 0; column < TABLEAU_COLUMNS; column++) {
    const cards = deck.slice(next, next + column + 1);
    next += column + 1;
    cards[cards.length - 1] = { ...cards[cards.length - 1], faceUp: true };
    tableau.push(cards);
  }

  return { stock: deck.slice(next), waste: [], foundations: SUITS.map(() => []), tableau };
}

export function pileOf(game: Game, ref: PileRef): Card[] {
  switch (ref.type) {
    case "stock":
      return game.stock;
    case "waste":
      return game.waste;
    case "foundation":
      return game.foundations[ref.index] ?? [];
    case "tableau":
      return game.tableau[ref.index] ?? [];
  }
}

const topOf = (pile: Card[]): Card | undefined => pile[pile.length - 1];

export const foundationFor = (card: Card): PileRef => ({
  type: "foundation",
  index: SUITS.indexOf(card.suit),
});

function fitsFoundation(game: Game, card: Card, index: number) {
  return SUITS[index] === card.suit && game.foundations[index].length === card.rank - 1;
}

function fitsTableau(card: Card, column: Card[]) {
  const top = topOf(column);
  if (!top) return card.rank === KING;

  return top.faceUp && isRed(top.suit) !== isRed(card.suit) && top.rank === card.rank + 1;
}

/** Number of face-up cards at the top of a tableau column: the run that can be picked up. */
export function faceUpCount(column: Card[]) {
  let count = 0;
  while (count < column.length && column[column.length - 1 - count].faceUp) count++;
  return count;
}

export function isLegal(game: Game, move: Move): boolean {
  if (move.kind === "draw") return game.stock.length > 0;
  if (move.kind === "recycle") return game.stock.length === 0 && game.waste.length > 0;

  const { from, to, count } = move;
  if (from.type === "stock" || to.type === "stock" || to.type === "waste") return false;
  if (from.type === to.type && pileKey(from) === pileKey(to)) return false;

  const source = pileOf(game, from);
  if (!Number.isInteger(count) || count < 1 || count > source.length) return false;

  // Only the top card leaves the waste or a foundation; a tableau column gives up a face-up run.
  if (from.type === "tableau" ? count > faceUpCount(source) : count !== 1) return false;

  const lead = source[source.length - count];

  if (to.type === "foundation") {
    return from.type !== "foundation" && count === 1 && fitsFoundation(game, lead, to.index);
  }

  return to.index >= 0 && to.index < TABLEAU_COLUMNS && fitsTableau(lead, game.tableau[to.index]);
}

/** Returns the game after `move`. The move must be legal: check with `isLegal` first. */
export function applyMove(game: Game, move: Move): Game {
  if (move.kind === "draw") {
    const taken = Math.min(move.count, game.stock.length);
    const drawn = game.stock
      .slice(game.stock.length - taken)
      .reverse()
      .map((card) => ({ ...card, faceUp: true }));

    return {
      ...game,
      stock: game.stock.slice(0, game.stock.length - taken),
      waste: [...game.waste, ...drawn],
    };
  }

  if (move.kind === "recycle") {
    return {
      ...game,
      stock: [...game.waste].reverse().map((card) => ({ ...card, faceUp: false })),
      waste: [],
    };
  }

  const source = pileOf(game, move.from);
  const moving = source.slice(source.length - move.count);
  const rest = source.slice(0, source.length - move.count);

  // Moving off a face-down tableau card turns it over.
  const exposed = topOf(rest);
  if (move.from.type === "tableau" && exposed && !exposed.faceUp) {
    rest[rest.length - 1] = { ...exposed, faceUp: true };
  }

  const next: Game = {
    stock: game.stock,
    waste: game.waste,
    foundations: [...game.foundations],
    tableau: [...game.tableau],
  };

  const put = (ref: PileRef, cards: Card[]) => {
    if (ref.type === "waste") next.waste = cards;
    else if (ref.type === "foundation") next.foundations[ref.index] = cards;
    else if (ref.type === "tableau") next.tableau[ref.index] = cards;
  };

  put(move.from, rest);
  put(move.to, [...pileOf(game, move.to), ...moving]);

  return next;
}

export const isWon = (game: Game) => game.foundations.every((pile) => pile.length === KING);

/**
 * Rebuilds every position of a game from its seed and move log.
 * Returns null when the log does not describe a legal game.
 */
export function replay(seed: number, log: Move[]): Game[] | null {
  const states = [deal(seed)];

  for (const move of log) {
    const current = states[states.length - 1];
    if (!isLegal(current, move)) return null;
    states.push(applyMove(current, move));
  }

  return states;
}

/** A run that already sits on the bare table gains nothing by moving to another empty column. */
function isIdleShuffle(game: Game, from: PileRef, count: number, to: PileRef) {
  return (
    from.type === "tableau" &&
    to.type === "tableau" &&
    game.tableau[to.index].length === 0 &&
    game.tableau[from.index].length === count
  );
}

/** Where a tapped card (or run) should go: its foundation first, then the leftmost useful column. */
export function bestDestination(game: Game, from: PileRef, count: number): PileRef | null {
  const source = pileOf(game, from);
  const lead = source[source.length - count];
  if (!lead) return null;

  const home = foundationFor(lead);
  if (isLegal(game, { kind: "move", from, to: home, count })) return home;

  let emptyColumn: PileRef | null = null;

  for (let index = 0; index < TABLEAU_COLUMNS; index++) {
    const to: PileRef = { type: "tableau", index };
    if (!isLegal(game, { kind: "move", from, to, count })) continue;
    if (game.tableau[index].length > 0) return to;
    if (!emptyColumn && !isIdleShuffle(game, from, count, to)) emptyColumn = to;
  }

  return emptyColumn;
}

function findFoundationMove(game: Game): Move | null {
  const sources: PileRef[] = [
    ...game.tableau.map((_, index): PileRef => ({ type: "tableau", index })),
    { type: "waste" },
  ];
  let best: { move: Move; rank: number } | null = null;

  for (const from of sources) {
    const card = topOf(pileOf(game, from));
    if (!card) continue;

    const move: Move = { kind: "move", from, to: foundationFor(card), count: 1 };
    if (isLegal(game, move) && (!best || card.rank < best.rank)) best = { move, rank: card.rank };
  }

  return best?.move ?? null;
}

function findTableauMove(game: Game, from: PileRef, count: number): Move | null {
  for (let index = 0; index < TABLEAU_COLUMNS; index++) {
    const move: Move = { kind: "move", from, to: { type: "tableau", index }, count };
    if (isLegal(game, move) && !isIdleShuffle(game, from, count, move.to)) return move;
  }

  return null;
}

/** True when turning through the stock would bring a playable card to the top of the waste. */
function stockHoldsAPlay(game: Game, draw: DrawCount) {
  let current = game;
  // One pass through what is left of the stock, then one full pass after turning the waste over.
  const turns = Math.ceil((game.stock.length * 2 + game.waste.length) / draw) + 1;

  for (let turn = 0; turn < turns; turn++) {
    if (current.stock.length > 0) current = applyMove(current, { kind: "draw", count: draw });
    else if (current.waste.length > 0) current = applyMove(current, { kind: "recycle" });
    else return false;

    const top = topOf(current.waste);
    if (!top) continue;

    const from: PileRef = { type: "waste" };
    if (isLegal(current, { kind: "move", from, to: foundationFor(top), count: 1 })) return true;
    if (findTableauMove(current, from, 1)) return true;
  }

  return false;
}

/** Suggests a move that makes progress, or null when nothing obvious is left. */
export function findHint(game: Game, draw: DrawCount): Move | null {
  const toFoundation = findFoundationMove(game);
  if (toFoundation) return toFoundation;

  // Moving a whole face-up run uncovers the face-down card beneath it.
  for (let index = 0; index < TABLEAU_COLUMNS; index++) {
    const column = game.tableau[index];
    const run = faceUpCount(column);
    if (run === 0 || run === column.length) continue;

    const move = findTableauMove(game, { type: "tableau", index }, run);
    if (move) return move;
  }

  if (game.waste.length > 0) {
    const move = findTableauMove(game, { type: "waste" }, 1);
    if (move) return move;
  }

  if (stockHoldsAPlay(game, draw)) {
    return game.stock.length > 0 ? { kind: "draw", count: draw } : { kind: "recycle" };
  }

  return null;
}

/**
 * Once every tableau card is face up the game can be played out without any more decisions,
 * as long as each stock card can be reached in turn.
 */
export function canAutoFinish(game: Game, draw: DrawCount) {
  if (isWon(game)) return false;
  if (game.tableau.some((column) => column.some((card) => !card.faceUp))) return false;

  return draw === 1 || game.stock.length + game.waste.length <= 1;
}

export function nextFinishMove(game: Game): Move | null {
  const toFoundation = findFoundationMove(game);
  if (toFoundation) return toFoundation;
  if (game.stock.length > 0) return { kind: "draw", count: 1 };
  if (game.waste.length > 0) return { kind: "recycle" };

  return null;
}

/** Ids of the cards that sit in a different pile in `after` than in `before`. */
export function movedCardIds(before: Game, after: Game): string[] {
  const locate = (game: Game) => {
    const places = new Map<string, string>();
    const record = (key: string, pile: Card[]) => pile.forEach((card) => places.set(card.id, key));

    record("stock", game.stock);
    record("waste", game.waste);
    game.foundations.forEach((pile, index) => record(`f${index}`, pile));
    game.tableau.forEach((pile, index) => record(`t${index}`, pile));

    return places;
  };

  const previous = locate(before);
  const moved: string[] = [];
  locate(after).forEach((key, id) => {
    if (previous.get(id) !== key) moved.push(id);
  });

  return moved;
}
