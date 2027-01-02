import React, { useMemo } from "react";
import type { Rules } from "@/lib/solitaire/core";
import { layOut } from "@/lib/solitaire/layout";

const CARD_W = 10;
const CARD_H = 14;
const GAP = 1.8;
const STEP = 0.27 * CARD_H;
const PREVIEW_SEED = 1;
/** Height to width, so that all previews line up. The pyramid fills it. */
const RATIO = 0.72;

const left = (x: number) => x * (CARD_W + GAP);

/** The table of a game as it is dealt, in miniature. */
const GamePreview = ({ rules }: { rules: Rules }) => {
  const cards = useMemo(
    () =>
      [...layOut(rules, rules.deal(PREVIEW_SEED)).values()]
        .sort((a, b) => a.layer - b.layer)
        .map(({ card, x, shift, row, y, drop }) => ({
          card,
          x: left(x) + shift * CARD_W,
          y: row * (CARD_H + 3) + y * CARD_H + drop * STEP,
        })),
    [rules],
  );

  const width = left(rules.columns) - GAP + 2;
  const height = width * RATIO;
  const bottom = Math.max(...cards.map(({ y }) => y)) + CARD_H + 1;

  return (
    <svg viewBox={`-1 ${bottom - height} ${width} ${height}`} aria-hidden="true">
      {rules.spots
        .filter(({ row, slot }) => !row && slot !== "none")
        .map(({ pile, x }) => (
          <rect
            key={pile}
            x={left(x)}
            width={CARD_W}
            height={CARD_H}
            rx="1.2"
            className="is-slot"
          />
        ))}
      {cards.map(({ card, x, y }) => (
        <rect
          key={card.id}
          x={x}
          y={y}
          width={CARD_W}
          height={CARD_H}
          rx="1.2"
          className={card.faceUp ? "is-face-up" : undefined}
        />
      ))}
    </svg>
  );
};

export default GamePreview;
