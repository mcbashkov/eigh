import {
  type Card,
  type PileId,
  range,
  type Rules,
  type Spot,
  type Table,
} from "@/lib/solitaire/core";

/** A face-down card takes up this much of the step between two face-up ones. */
const FACE_DOWN_STEP = 0.37;
/** Sideways steps, in card widths. */
const WASTE_STEP = 0.36;
const BUNDLE_STEP = 0.14;

/** Where a card lies. Lengths are in card widths and heights unless they say otherwise. */
export interface PlacedCard {
  card: Card;
  pile: PileId;
  /** Cards picked up together with this one: itself and everything on top of it. */
  count: number;
  /** Place on the grid of columns, and the distance to the right of it. */
  x: number;
  shift: number;
  row: number;
  y: number;
  /** Steps down a fanned column: of this card, and of the last card in the column. */
  drop: number;
  extent: number;
  layer: number;
  playable: boolean;
}

export const isFanned = (spot: Spot) => spot.fan === "down";

/** How far down each card of a fanned column lies, in steps. */
function fanOut(cards: Card[]) {
  let extent = 0;
  const drops = cards.map((_, index) => {
    if (index > 0) extent += cards[index - 1].faceUp ? 1 : FACE_DOWN_STEP;
    return extent;
  });

  return { drops, extent };
}

export const fanExtent = (cards: Card[]) => fanOut(cards).extent;

function shiftOf(spot: Spot, index: number, size: number) {
  if (spot.spread) return Math.max(0, index - Math.max(0, size - spot.spread)) * WASTE_STEP;
  return spot.bundle ? Math.floor(index / spot.bundle) * BUNDLE_STEP : 0;
}

/** Every card of a table by id, with its place. */
export function layOut(rules: Rules, table: Table) {
  const placed = new Map<string, PlacedCard>();

  for (const spot of rules.spots) {
    const cards = table.piles[spot.pile];
    const fan = isFanned(spot) ? fanOut(cards) : null;
    const y = spot.y ?? 0;

    cards.forEach((card, index) => {
      const count = cards.length - index;
      placed.set(card.id, {
        card,
        pile: spot.pile,
        count,
        x: spot.x,
        shift: shiftOf(spot, index, cards.length),
        row: spot.row ?? 0,
        y,
        drop: fan ? fan.drops[index] : 0,
        extent: fan ? fan.extent : 0,
        // Further down the pyramid is further up the pile.
        layer: index + Math.round(y * 2),
        playable: rules.canLift(table, spot.pile, count),
      });
    });
  }

  return placed;
}

/** How much wider than one card a pile is, in card widths. */
export const overhang = (spot: Spot, size: number) =>
  Math.max(0, ...range(size).map((index) => shiftOf(spot, index, size)));
