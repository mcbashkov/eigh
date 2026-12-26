"use client";

import React, { useCallback, useMemo, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import PlayingCard, { SuitIcon } from "@/components/solitaire/PlayingCard";
import type { SolitaireAction } from "@/components/solitaire/useSolitaire";
import {
  bestDestination,
  cardName,
  createDeck,
  faceUpCount,
  foundationFor,
  isLegal,
  pileKey,
  pileOf,
  SUITS,
  TABLEAU_COLUMNS,
  type Card,
  type DrawCount,
  type Game,
  type Move,
  type PileRef,
} from "@/lib/solitaire";
import { cn } from "@/lib/utils";

/** How far each card in a column sits below the one before it, in card heights. */
const FACE_DOWN_STEP = 0.1;
const FACE_UP_STEP = 0.27;
const WASTE_STEP = 0.36;
const FOUNDATION_COLUMN = 3;
const MOVED_LAYER = 100;
const DRAG_LAYER = 500;
const DRAG_THRESHOLD_PX = 5;

const CARD_IDS = createDeck().map((card) => card.id);

interface PlacedCard {
  card: Card;
  pile: PileRef;
  /** Cards picked up together with this one: itself and everything on top of it. */
  count: number;
  column: number;
  shift: number;
  top: string;
  layer: number;
  playable: boolean;
}

interface Press {
  pointerId: number;
  cardId: string;
  x: number;
  y: number;
  /** The cards being carried, once the press has turned into a drag. */
  carried: string[];
}

interface BoardProps {
  game: Game;
  draw: DrawCount;
  moved: string[];
  hint: Move | null;
  locked: boolean;
  dispatch: React.Dispatch<SolitaireAction>;
}

/** Offsets of a column's cards and of its last card, in card heights. */
function fanOut(cards: Card[]) {
  let extent = 0;
  const offsets = cards.map((_, index) => {
    if (index > 0) extent += cards[index - 1].faceUp ? FACE_UP_STEP : FACE_DOWN_STEP;
    return extent;
  });

  return { offsets, extent };
}

/** Long columns close up so that they never run further than --fan-cap card heights. */
const fanned = (offset: number, extent: number) =>
  extent === 0
    ? "0px"
    : `calc(${offset.toFixed(3)} * min(1, var(--fan-cap) / ${extent.toFixed(3)}) * var(--card-h))`;

function layOut(game: Game, draw: DrawCount) {
  const placed = new Map<string, PlacedCard>();

  game.stock.forEach((card, index) =>
    placed.set(card.id, {
      card,
      pile: { type: "stock" },
      count: 1,
      column: 0,
      shift: 0,
      top: "0px",
      layer: index,
      playable: false,
    }),
  );

  const fanStart = Math.max(0, game.waste.length - draw);
  game.waste.forEach((card, index) =>
    placed.set(card.id, {
      card,
      pile: { type: "waste" },
      count: 1,
      column: 1,
      shift: Math.max(0, index - fanStart) * WASTE_STEP,
      top: "0px",
      layer: index,
      playable: index === game.waste.length - 1,
    }),
  );

  game.foundations.forEach((pile, column) =>
    pile.forEach((card, index) =>
      placed.set(card.id, {
        card,
        pile: { type: "foundation", index: column },
        count: 1,
        column: FOUNDATION_COLUMN + column,
        shift: 0,
        top: "0px",
        layer: index,
        playable: index === pile.length - 1,
      }),
    ),
  );

  game.tableau.forEach((pile, column) => {
    const { offsets, extent } = fanOut(pile);

    pile.forEach((card, index) =>
      placed.set(card.id, {
        card,
        pile: { type: "tableau", index: column },
        count: pile.length - index,
        column,
        shift: 0,
        top: `calc(var(--tableau-top) + ${fanned(offsets[index], extent)})`,
        layer: index,
        playable: card.faceUp,
      }),
    );
  });

  return placed;
}

const columnLabel = (cards: Card[], index: number) => {
  if (cards.length === 0) return `Column ${index + 1}, empty`;
  const faceDown = cards.length - faceUpCount(cards);
  return `Column ${index + 1}, ${faceDown} face down, ${cards.length - faceDown} face up`;
};

const overlap = (a: DOMRect, b: DOMRect) =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

const Board = ({ game, draw, moved, hint, locked, dispatch }: BoardProps) => {
  const boardRef = useRef<HTMLDivElement>(null);
  const pressRef = useRef<Press | null>(null);
  const draggedRef = useRef(false);
  const [dragIds, setDragIds] = useState<string[]>([]);

  const placed = useMemo(() => layOut(game, draw), [game, draw]);
  const movedIds = useMemo(() => new Set(moved), [moved]);
  const extent = Math.max(...game.tableau.map((column) => fanOut(column).extent));

  const hintedKeys = useMemo(() => {
    const keys = new Set<string>();
    if (!hint) return keys;
    if (hint.kind !== "move") return keys.add("stock");

    pileOf(game, hint.from)
      .slice(-hint.count)
      .forEach((card) => keys.add(card.id));
    const target = pileOf(game, hint.to);
    return keys.add(target.length > 0 ? target[target.length - 1].id : pileKey(hint.to));
  }, [game, hint]);

  const cardElement = (id: string) =>
    boardRef.current?.querySelector<HTMLElement>(`[data-card="${id}"]`) ?? null;

  const turnStock = useCallback(() => {
    if (locked) return;
    dispatch({
      type: "play",
      move: game.stock.length > 0 ? { kind: "draw", count: draw } : { kind: "recycle" },
    });
  }, [dispatch, draw, game, locked]);

  const refuse = (item: PlacedCard) => {
    dispatch({ type: "say", text: `Nowhere to put the ${cardName(item.card)} right now.` });

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    cardElement(item.card.id)
      ?.querySelector(".card-inner")
      ?.animate(
        [0, -4, 4, -2, 0].map((x) => ({ translate: `${x}px 0` })),
        { duration: 220, easing: "ease-out" },
      );
  };

  const cardAt = (target: EventTarget) => {
    const id = (target as Element).closest<HTMLElement>("[data-card]")?.dataset.card;
    const item = id ? placed.get(id) : undefined;
    return item?.playable ? item : undefined;
  };

  const handleClick = (event: React.MouseEvent) => {
    // A drag ends in a click too. Keyboard clicks (detail 0) never follow a drag.
    if (draggedRef.current && event.detail > 0) return;

    const item = cardAt(event.target);
    // The second click of a double click would otherwise play whatever card was just uncovered.
    if (!item || locked || event.detail > 1) return;

    const to = bestDestination(game, item.pile, item.count);
    if (to) {
      dispatch({ type: "play", move: { kind: "move", from: item.pile, to, count: item.count } });
    } else if (item.pile.type !== "foundation") {
      refuse(item);
    }
  };

  const handlePointerDown = (event: React.PointerEvent) => {
    draggedRef.current = false;
    if (locked || event.button !== 0 || !event.isPrimary) return;

    const item = cardAt(event.target);
    if (!item) return;
    pressRef.current = {
      pointerId: event.pointerId,
      cardId: item.card.id,
      x: event.clientX,
      y: event.clientY,
      carried: [],
    };
  };

  const handlePointerMove = (event: React.PointerEvent) => {
    const press = pressRef.current;
    const board = boardRef.current;
    if (!press || !board || press.pointerId !== event.pointerId) return;
    if (event.buttons === 0) {
      // Released outside the table before the drag began.
      pressRef.current = null;
      return;
    }

    const dx = event.clientX - press.x;
    const dy = event.clientY - press.y;

    if (press.carried.length === 0) {
      const item = placed.get(press.cardId);
      if (!item || Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;

      draggedRef.current = true;
      cardElement(press.cardId)?.setPointerCapture(event.pointerId);
      press.carried = pileOf(game, item.pile)
        .slice(-item.count)
        .map((card) => card.id);
      setDragIds(press.carried);
    }

    // Set straight on the element so that following the pointer needs no render.
    board.style.setProperty("--drag-x", `${dx}px`);
    board.style.setProperty("--drag-y", `${dy}px`);
  };

  const endDrag = (drop: boolean) => {
    const press = pressRef.current;
    pressRef.current = null;
    if (!press || press.carried.length === 0) return;

    const item = placed.get(press.cardId);
    const card = cardElement(press.cardId)?.getBoundingClientRect();
    let target: { to: PileRef; area: number } | null = null;

    if (drop && item && card) {
      const piles: PileRef[] = [
        foundationFor(item.card),
        ...game.tableau.map((_, index): PileRef => ({ type: "tableau", index })),
      ];

      for (const to of piles) {
        if (!isLegal(game, { kind: "move", from: item.pile, to, count: item.count })) continue;
        // The four foundations accept a card anywhere along their row.
        const slots =
          to.type === "foundation"
            ? SUITS.map((_, index) => pileKey({ type: "foundation", index }))
            : [pileKey(to)];

        for (const key of slots) {
          const slot = boardRef.current?.querySelector(`[data-pile="${key}"]`);
          const area = slot ? overlap(card, slot.getBoundingClientRect()) : 0;
          if (area > 0 && (!target || area > target.area)) target = { to, area };
        }
      }
    }

    if (item && target) {
      dispatch({
        type: "play",
        move: { kind: "move", from: item.pile, to: target.to, count: item.count },
      });
    } else {
      dispatch({ type: "settle", ids: press.carried });
    }
    setDragIds([]);
  };

  /** Arrow keys walk the table, 1 to 7 and F send the focused card somewhere specific. */
  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    const item = cardAt(event.target);
    const key = event.key;

    if (item && !locked && (/^[1-7]$/.test(key) || key.toLowerCase() === "f")) {
      const to: PileRef = /^[1-7]$/.test(key)
        ? { type: "tableau", index: Number(key) - 1 }
        : foundationFor(item.card);
      const move: Move = { kind: "move", from: item.pile, to, count: item.count };

      event.preventDefault();
      if (isLegal(game, move)) dispatch({ type: "play", move });
      else refuse(item);
      return;
    }

    if (!key.startsWith("Arrow")) return;
    event.preventDefault();

    const stock = boardRef.current?.querySelector<HTMLElement>('[data-pile="stock"]') ?? null;
    const topRow: (HTMLElement | null)[] = [
      stock,
      ...[game.waste, ...game.foundations].map((pile) =>
        pile.length > 0 ? cardElement(pile[pile.length - 1].id) : null,
      ),
    ];
    const isTableau = item?.pile.type === "tableau";
    let next: HTMLElement | null = null;

    if (key === "ArrowLeft" || key === "ArrowRight") {
      const step = key === "ArrowLeft" ? -1 : 1;
      const row = isTableau
        ? game.tableau.map((pile) =>
            pile.length > 0 ? cardElement(pile[pile.length - 1].id) : null,
          )
        : topRow;
      let index = isTableau
        ? (item.pile as { index: number }).index
        : Math.max(0, topRow.indexOf(event.target as HTMLElement));

      do index += step;
      while (index >= 0 && index < row.length && !row[index]);
      next = row[index] ?? null;
    } else if (isTableau) {
      const pile = pileOf(game, item.pile);
      const index = pile.length - item.count + (key === "ArrowUp" ? -1 : 1);
      if (pile[index]?.faceUp) next = cardElement(pile[index].id);
      else if (key === "ArrowUp") next = topRow[item.column > 2 ? item.column - 1 : 0] ?? stock;
    } else if (key === "ArrowDown") {
      const from = item?.column ?? 0;
      const nearest = game.tableau
        .map((pile, index) => ({ pile, distance: Math.abs(index - from) }))
        .filter(({ pile }) => pile.length > 0)
        .sort((a, b) => a.distance - b.distance)[0];
      if (nearest) {
        next = cardElement(nearest.pile[nearest.pile.length - faceUpCount(nearest.pile)].id);
      }
    }

    next?.focus();
  };

  const stockLabel =
    game.stock.length > 0
      ? `Draw from the stock, ${game.stock.length} left`
      : game.waste.length > 0
        ? "Turn the waste back over"
        : "Stock, empty";

  return (
    <div className="felt">
      <div
        ref={boardRef}
        role="group"
        aria-label="Solitaire table"
        className={cn("board", { "is-locked": locked })}
        style={{ "--extent": Math.max(extent, 1.6).toFixed(3) } as React.CSSProperties}
        onClick={handleClick}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={() => endDrag(true)}
        onPointerCancel={() => endDrag(false)}
        onKeyDown={handleKeyDown}
      >
        <button
          type="button"
          data-pile="stock"
          aria-label={stockLabel}
          className={cn("stock", { "is-hinted": hintedKeys.has("stock") })}
          onClick={turnStock}
        >
          {game.stock.length === 0 && game.waste.length > 0 && <RotateCcw aria-hidden="true" />}
        </button>

        {SUITS.map((suit, index) => (
          <div
            key={suit}
            data-pile={pileKey({ type: "foundation", index })}
            role="img"
            aria-label={`Foundation for ${suit}, ${game.foundations[index].length} of 13`}
            className={cn("slot", { "is-hinted": hintedKeys.has(`f${index}`) })}
            style={{ "--column": FOUNDATION_COLUMN + index } as React.CSSProperties}
          >
            <SuitIcon suit={suit} />
          </div>
        ))}

        {Array.from({ length: TABLEAU_COLUMNS }, (_, index) => {
          const fan = fanOut(game.tableau[index]);

          return (
            <div
              key={index}
              data-pile={pileKey({ type: "tableau", index })}
              role="img"
              aria-label={columnLabel(game.tableau[index], index)}
              className={cn("slot is-column", {
                "is-empty": game.tableau[index].length === 0,
                "is-hinted": hintedKeys.has(`t${index}`),
              })}
              style={
                {
                  "--column": index,
                  "--reach": fanned(fan.extent, fan.extent),
                } as React.CSSProperties
              }
            />
          );
        })}

        {/* Always in the same order, so that each card keeps its element and can glide. */}
        {CARD_IDS.map((id) => {
          const item = placed.get(id);
          if (!item) return null;
          const dragging = dragIds.includes(id);

          return (
            <PlayingCard
              key={id}
              card={item.card}
              column={item.column}
              shift={item.shift}
              top={item.top}
              layer={item.layer + 1 + (dragging ? DRAG_LAYER : movedIds.has(id) ? MOVED_LAYER : 0)}
              playable={item.playable}
              hinted={hintedKeys.has(id)}
              dragging={dragging}
            />
          );
        })}
      </div>
    </div>
  );
};

export default Board;
