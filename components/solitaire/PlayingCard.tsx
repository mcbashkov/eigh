import React, { memo } from "react";
import { cardName, isRed, RANK_LABELS, type Card, type Suit } from "@/lib/solitaire/core";
import { cn } from "@/lib/utils";

const SUIT_PATHS: Record<Suit, string> = {
  spades:
    "M12 1.5C9.6 5.6 2.5 9 2.5 14.2c0 2.8 2 4.7 4.5 4.7 1.7 0 3.1-.8 4-2.1-.2 2.4-1.1 4.2-2.8 5.7h7.6c-1.7-1.5-2.6-3.3-2.8-5.7.9 1.3 2.3 2.1 4 2.1 2.5 0 4.5-1.9 4.5-4.7C21.5 9 14.4 5.6 12 1.5Z",
  hearts:
    "M12 21.8C9.9 18 2 13.9 2 8c0-3.2 2.3-5.5 5.2-5.5 2.1 0 3.9 1.2 4.8 3.2.9-2 2.7-3.2 4.8-3.2C19.7 2.5 22 4.8 22 8c0 5.9-7.9 10-10 13.8Z",
  clubs:
    "M12 1.7a4.6 4.6 0 0 0-3.6 7.5 4.7 4.7 0 1 0 2.5 7.5c-.2 2.3-1.1 4.2-2.7 5.8h7.6c-1.6-1.6-2.5-3.5-2.7-5.8a4.7 4.7 0 1 0 2.5-7.5A4.6 4.6 0 0 0 12 1.7Z",
  diamonds:
    "M12 1.5C13.9 5.4 16.8 9 20.3 12c-3.5 3-6.4 6.6-8.3 10.5C10.1 18.6 7.2 15 3.7 12 7.2 9 10.1 5.4 12 1.5Z",
};

export const SuitIcon = ({ suit, className }: { suit: Suit; className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
    <path d={SUIT_PATHS[suit]} />
  </svg>
);

interface PlayingCardProps {
  card: Card;
  /** Place on the grid of columns, plus a sideways shift in card widths. */
  x: number;
  shift: number;
  /** Vertical position as a CSS length. */
  top: string;
  layer: number;
  playable: boolean;
  hinted: boolean;
  selected: boolean;
  dragging: boolean;
  /** Whether the Tab key stops here. The arrow keys go on to the other cards. */
  tabStop: boolean;
}

const PlayingCard = ({
  card,
  x,
  shift,
  top,
  layer,
  playable,
  hinted,
  selected,
  dragging,
  tabStop,
}: PlayingCardProps) => (
  <button
    type="button"
    data-card={card.id}
    tabIndex={tabStop ? 0 : -1}
    disabled={!playable}
    aria-hidden={!playable}
    aria-label={cardName(card)}
    aria-pressed={selected || undefined}
    className={cn("card", {
      "is-face-up": card.faceUp,
      "is-red": isRed(card.suit),
      "is-hinted": hinted,
      "is-selected": selected,
      "is-dragging": dragging,
    })}
    style={
      {
        "--column": x,
        "--shift": shift,
        "--top": top,
        zIndex: layer,
      } as React.CSSProperties
    }
  >
    <span className="card-inner">
      <span className="card-back" />
      <span className="card-face">
        <span className="card-index">
          {RANK_LABELS[card.rank - 1]}
          <SuitIcon suit={card.suit} />
        </span>
        {card.rank > 10 ? (
          <span className="card-court">{RANK_LABELS[card.rank - 1]}</span>
        ) : (
          <SuitIcon suit={card.suit} className={cn("card-suit", { "is-ace": card.rank === 1 })} />
        )}
      </span>
    </span>
  </button>
);

export default memo(PlayingCard);
