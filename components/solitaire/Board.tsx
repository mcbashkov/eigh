"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import PlayingCard, { SuitIcon } from "@/components/solitaire/PlayingCard";
import type { GameAction } from "@/components/solitaire/useGame";
import {
  type Card,
  cardName,
  KING,
  type Move,
  type PileId,
  RANK_LABELS,
  type Rules,
  type Spot,
  type Table,
  topOf,
} from "@/lib/solitaire/core";
import { fanExtent, isFanned, layOut, overhang, type PlacedCard } from "@/lib/solitaire/layout";
import { cn } from "@/lib/utils";

const MOVED_LAYER = 200;
const DRAG_LAYER = 500;
const DRAG_THRESHOLD_PX = 5;
/** Room for a column of this many steps, so that the table doesn't shrink as it empties. */
const LEAST_EXTENT = 6;

interface Press {
  pointerId: number;
  cardId: string;
  x: number;
  y: number;
  /** The cards being carried, once the press has turned into a drag. */
  carried: string[];
}

interface BoardProps {
  label: string;
  rules: Rules;
  table: Table;
  moved: string[];
  hint: Move | null;
  selected: PileId | null;
  locked: boolean;
  dispatch: React.Dispatch<GameAction>;
}

/** Long columns close up so that they never run further than --fan-cap card heights. */
const fanned = (drop: number, extent: number) =>
  drop === 0
    ? "0px"
    : `calc(${drop.toFixed(3)} * min(var(--step), var(--fan-cap) / ${extent.toFixed(3)}) * var(--card-h))`;

const cardTop = ({ row, y, drop, extent }: PlacedCard) =>
  row === 0 ? `calc(${y} * var(--card-h))` : `calc(var(--second-row) + ${fanned(drop, extent)})`;

function slotLabel({ pile, slot }: Spot, cards: Card[], game: Rules) {
  const number = Number(pile.slice(1)) + 1;
  if (pile === "done") return `Cards taken away: ${cards.length}`;
  if (pile[0] === "c") return `Free cell ${number}${cards.length === 0 ? ", empty" : ""}`;
  if (pile[0] === "f") {
    return slot
      ? `Foundation for ${slot}, ${cards.length} of ${KING}`
      : `Finished run ${number} of ${game.spots.filter((spot) => spot.pile[0] === "f").length}, ${cards.length > 0 ? "done" : "empty"}`;
  }

  if (cards.length === 0) return `Column ${number}, empty`;
  const hidden = cards.filter((card) => !card.faceUp).length;
  return `Column ${number}, ${hidden > 0 ? `${hidden} face down, ` : ""}${cards.length - hidden} face up`;
}

function stockLabel({ piles, turns }: Table, redeals = Infinity) {
  const { stock, waste } = piles;
  if (stock.length > 0) {
    return waste
      ? `Draw from the stock, ${stock.length} left`
      : `Deal a new row, ${stock.length} cards left`;
  }
  if (!waste || waste.length === 0) return "Stock, empty";
  return turns < redeals ? "Turn the waste back over" : "Stock, empty. The waste stays as it is";
}

const overlap = (a: DOMRect, b: DOMRect) =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

interface Stop {
  /** A card id, or "stock". */
  id: string;
  x: number;
  y: number;
}

/** The stop that the eye would pick when looking from one in a direction. */
function nextStop(stops: Stop[], from: Stop, key: string) {
  const across = key === "ArrowLeft" || key === "ArrowRight";
  const sign = key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1;
  let best: { stop: Stop; cost: number } | null = null;

  for (const stop of stops) {
    const ahead = sign * (across ? stop.x - from.x : stop.y - from.y);
    const aside = Math.abs(across ? stop.y - from.y : stop.x - from.x);
    if (ahead < 0.05 || (across && aside > ahead * 4)) continue;
    const cost = ahead + aside * (across ? 1 : 3);
    if (!best || cost < best.cost) best = { stop, cost };
  }

  return best?.stop ?? null;
}

const Board = ({ label, rules, table, moved, hint, selected, locked, dispatch }: BoardProps) => {
  const boardRef = useRef<HTMLDivElement>(null);
  const pressRef = useRef<Press | null>(null);
  const draggedRef = useRef(false);
  /** Where the keyboard last played from, in case the focused card leaves the game. */
  const keyboardRef = useRef<Stop | null>(null);
  const [dragIds, setDragIds] = useState<string[]>([]);

  const { piles } = table;
  const hasStock = "stock" in piles;
  const placed = useMemo(() => layOut(rules, table), [rules, table]);
  const movedIds = useMemo(() => new Set(moved), [moved]);
  const cardIds = useMemo(
    () =>
      Object.values(rules.deal(0).piles)
        .flatMap((cards) => cards.map((card) => card.id))
        .sort(),
    [rules],
  );

  const stops = useMemo(() => {
    const list: Stop[] = hasStock ? [{ id: "stock", x: 0, y: 0 }] : [];
    for (const [id, { x, shift, row, y, drop, playable }] of placed) {
      if (playable) list.push({ id, x: x + shift, y: y + row * 1.2 + drop * 0.27 });
    }
    return list;
  }, [hasStock, placed]);

  const tall = rules.spots.filter(isFanned);
  const extent = Math.max(LEAST_EXTENT, ...tall.map((spot) => fanExtent(piles[spot.pile])));
  const height =
    tall.length > 0
      ? `calc(var(--second-row) + var(--card-h) + ${fanned(extent, extent)})`
      : `calc(${1 + Math.max(...rules.spots.map((spot) => spot.y ?? 0))} * var(--card-h))`;

  /** Ids of cards, and of piles that have none. */
  const hintedKeys = useMemo(() => {
    const keys = new Set<string>();
    const addTop = (pile: PileId) => keys.add(topOf(piles[pile])?.id ?? pile);

    if (selected) rules.targets(table, selected, 1).forEach(addTop);
    if (hint?.kind === "stock") keys.add("stock");
    if (hint?.kind === "move") {
      piles[hint.from].slice(-hint.count).forEach((card) => keys.add(card.id));
      addTop(hint.to);
    }
    return keys;
  }, [hint, piles, rules, selected, table]);
  const selectedId = selected && topOf(piles[selected])?.id;

  const elementOf = (id: string) =>
    boardRef.current?.querySelector<HTMLElement>(
      id === "stock" ? '[data-pile="stock"]' : `[data-card="${id}"]`,
    ) ?? null;

  useEffect(() => {
    const from = keyboardRef.current;
    keyboardRef.current = null;
    if (!from || stops.length === 0) return;
    const focused = document.activeElement;
    if (focused instanceof HTMLButtonElement && !focused.disabled) return;

    const distance = (stop: Stop) => Math.hypot(stop.x - from.x, stop.y - from.y);
    const nearest = stops.reduce((a, b) => (distance(b) < distance(a) ? b : a));
    elementOf(nearest.id)?.focus();
  }, [stops]);

  // Says that a finger on a card isn't scrolling. Without this, Chrome takes a quick drag for a
  // flick of the page and swallows the next tap, as the one that stops it.
  useEffect(() => {
    const board = boardRef.current;
    const claim = (event: TouchEvent) => {
      const onCard = (event.target as Element).closest("[data-card]:not(:disabled)");
      if (onCard && event.cancelable) event.preventDefault();
    };

    board?.addEventListener("touchmove", claim, { passive: false });
    return () => board?.removeEventListener("touchmove", claim);
  }, []);

  const shake = (id: string) => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    elementOf(id)
      ?.querySelector(".card-inner")
      ?.animate(
        [0, -4, 4, -2, 0].map((x) => ({ translate: `${x}px 0` })),
        { duration: 220, easing: "ease-out" },
      );
  };

  const refuse = ({ pile, count, card }: PlacedCard) => {
    const reason = rules.refusal?.(table, pile, count);
    dispatch({ type: "say", text: reason ?? `Nowhere to put the ${cardName(card)} right now.` });
    shake(card.id);
  };

  const turnStock = () => {
    if (locked) return;
    if (rules.isLegal(table, { kind: "stock" })) {
      dispatch({ type: "play", move: { kind: "stock" } });
      return;
    }
    const reason = rules.refusal?.(table, "stock", 1);
    if (reason) dispatch({ type: "say", text: reason });
  };

  const play = (item: PlacedCard, to: PileId) =>
    dispatch({ type: "play", move: { kind: "move", from: item.pile, to, count: item.count } });

  const pickPair = (item: PlacedCard) => {
    const { pile, count, card } = item;
    if (selected === pile) {
      dispatch({ type: "select", pile: null });
    } else if (
      selected &&
      rules.isLegal(table, { kind: "move", from: selected, to: pile, count })
    ) {
      dispatch({ type: "play", move: { kind: "move", from: selected, to: pile, count } });
    } else {
      const targets = rules.targets(table, pile, count);
      if (targets.length === 0) refuse(item);
      else if (targets[0] === "done") play(item, "done");
      else {
        const partner = RANK_LABELS[topOf(piles[targets[0]])!.rank - 1];
        dispatch({
          type: "select",
          pile,
          text: `Now tap ${partner === "A" || partner === "8" ? "an" : "a"} ${partner} to go with the ${cardName(card)}.`,
        });
      }
    }
  };

  const cardAt = (target: EventTarget) => {
    const id = (target as Element).closest<HTMLElement>("[data-card]")?.dataset.card;
    const item = id ? placed.get(id) : undefined;
    return item?.playable ? item : undefined;
  };

  const rememberFocus = (item: PlacedCard) => {
    keyboardRef.current = stops.find((stop) => stop.id === item.card.id) ?? null;
  };

  const handleClick = (event: React.MouseEvent) => {
    // A drag ends in a click too. Keyboard clicks (detail 0) never follow a drag.
    if (draggedRef.current && event.detail > 0) return;

    const item = cardAt(event.target);
    // The second click of a double click would otherwise play whatever card was just uncovered.
    if (!item || locked || event.detail > 1) return;

    if (event.detail === 0) rememberFocus(item);
    if (rules.inPairs) return pickPair(item);

    const [to] = rules.targets(table, item.pile, item.count);
    if (to) play(item, to);
    else if (item.pile[0] !== "f") refuse(item);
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
      elementOf(press.cardId)?.setPointerCapture(event.pointerId);
      press.carried = piles[item.pile].slice(-item.count).map((card) => card.id);
      setDragIds(press.carried);
    }

    // Set straight on the element so that following the pointer needs no render.
    board.style.setProperty("--drag-x", `${dx}px`);
    board.style.setProperty("--drag-y", `${dy}px`);
  };

  /** Where a card can be dropped for a pile: on its slot, or else on its top card. */
  const dropZones = (pile: PileId) => {
    // The foundations are so alike that a card may land on any of them.
    const names = pile[0] === "f" ? rules.piles.filter((id) => id[0] === "f") : [pile];
    return names.map((name) => {
      const top = topOf(piles[name]);
      const slot = boardRef.current?.querySelector(`[data-pile="${name}"]`);
      return slot ?? (top ? elementOf(top.id) : null);
    });
  };

  const endDrag = (drop: boolean) => {
    const press = pressRef.current;
    pressRef.current = null;
    if (!press || press.carried.length === 0) return;

    const item = placed.get(press.cardId);
    const card = elementOf(press.cardId)?.getBoundingClientRect();
    let target: { to: PileId; area: number } | null = null;

    if (drop && item && card) {
      for (const to of rules.piles) {
        const move: Move = { kind: "move", from: item.pile, to, count: item.count };
        if (!rules.isLegal(table, move)) continue;

        for (const zone of dropZones(to)) {
          const area = zone ? overlap(card, zone.getBoundingClientRect()) : 0;
          if (area > 0 && (!target || area > target.area)) target = { to, area };
        }
      }
    }

    if (item && target) play(item, target.to);
    else dispatch({ type: "settle", ids: press.carried });
    setDragIds([]);
  };

  /** Arrow keys walk the table. Numbers, F and C send the focused card somewhere specific. */
  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    const item = cardAt(event.target);

    if (event.key.startsWith("Arrow")) {
      event.preventDefault();
      const from = stops.find((stop) => stop.id === (item?.card.id ?? "stock")) ?? stops[0];
      const next = from && nextStop(stops, from, event.key);
      if (next) elementOf(next.id)?.focus();
      return;
    }

    const wanted = /^\d$/.test(key) ? `t${(Number(key) + 9) % 10}` : key;
    const matches = rules.piles.filter((pile) =>
      wanted === "f" || wanted === "c" ? pile[0] === wanted : pile === wanted,
    );
    if (!item || locked || matches.length === 0 || !/^(\d|f|c)$/.test(key)) return;

    event.preventDefault();
    const to = matches.find((pile) =>
      rules.isLegal(table, { kind: "move", from: item.pile, to: pile, count: item.count }),
    );
    rememberFocus(item);
    if (to) play(item, to);
    else refuse(item);
  };

  const redealable = hasStock && piles.stock.length === 0 && piles.waste?.length > 0;

  return (
    <div className="felt">
      <div
        ref={boardRef}
        role="group"
        aria-label={label}
        data-columns={rules.columns}
        className={cn("board", { "is-locked": locked, "in-pairs": rules.inPairs })}
        style={{ height }}
        onClick={handleClick}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={() => endDrag(true)}
        onPointerCancel={() => endDrag(false)}
        onKeyDown={handleKeyDown}
      >
        {rules.spots.map((spot) => {
          const { pile, slot, x } = spot;
          const cards = piles[pile];

          if (pile === "stock") {
            return (
              <button
                key={pile}
                type="button"
                data-pile="stock"
                aria-label={stockLabel(table, rules.redeals)}
                className={cn("stock", { "is-hinted": hintedKeys.has("stock") })}
                style={{ "--overhang": overhang(spot, cards.length) } as React.CSSProperties}
                onClick={turnStock}
              >
                {redealable && rules.isLegal(table, { kind: "stock" }) && (
                  <RotateCcw aria-hidden="true" />
                )}
              </button>
            );
          }
          if (slot === "none") return null;

          const reach = isFanned(spot) ? fanExtent(cards) : 0;
          return (
            <div
              key={pile}
              data-pile={pile}
              role="img"
              aria-label={slotLabel(spot, cards, rules)}
              className={cn("slot", {
                "is-column": isFanned(spot),
                "is-empty": cards.length === 0,
                "is-hinted": hintedKeys.has(pile),
              })}
              style={{ "--column": x, "--reach": fanned(reach, reach) } as React.CSSProperties}
            >
              {slot && <SuitIcon suit={slot} />}
            </div>
          );
        })}

        {/* Always in the same order, so that each card keeps its element and can glide. */}
        {cardIds.map((id) => {
          const item = placed.get(id);
          if (!item) return null;
          const dragging = dragIds.includes(id);

          return (
            <PlayingCard
              key={id}
              card={item.card}
              x={item.x}
              shift={item.shift}
              top={cardTop(item)}
              layer={item.layer + 1 + (dragging ? DRAG_LAYER : movedIds.has(id) ? MOVED_LAYER : 0)}
              playable={item.playable}
              hinted={hintedKeys.has(id)}
              selected={id === selectedId}
              dragging={dragging}
              tabStop={!hasStock && stops[0]?.id === id}
            />
          );
        })}
      </div>
    </div>
  );
};

export default Board;
