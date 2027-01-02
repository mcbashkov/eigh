import React, { useMemo } from "react";
import GamePreview from "@/components/solitaire/GamePreview";
import { SuitIcon } from "@/components/solitaire/PlayingCard";
import { readLevel } from "@/components/solitaire/storage";
import { levelHref, menuHref } from "@/components/solitaire/useView";
import { isRed, RANK_LABELS, type Suit } from "@/lib/solitaire/core";
import { DEALS_PER_LEVEL, GAME_IDS, type GameId, GAMES, LEVELS } from "@/lib/solitaire/games";
import { cn } from "@/lib/utils";

/** The ten levels of a game are the ace to the ten of its suit. */
const SUIT_OF: Record<GameId, Suit> = {
  klondike: "spades",
  freecell: "hearts",
  spider: "clubs",
  pyramid: "diamonds",
};

const Menu = ({ id }: { id: GameId }) => {
  const game = GAMES[id];
  const suit = SUIT_OF[id];
  const progress = useMemo(() => LEVELS.map((_, level) => readLevel(id, level)), [id]);

  return (
    <div className="menu">
      <h1>Solitaire</h1>

      <nav aria-label="Games" className="games">
        {GAME_IDS.map((other) => (
          <a
            key={other}
            href={menuHref(other)}
            aria-current={other === id ? "true" : undefined}
            className={cn({ "is-active": other === id })}
          >
            <GamePreview rules={GAMES[other].levels[0].rules} />
            {GAMES[other].name}
          </a>
        ))}
      </nav>

      <p className="intro">
        {game.goal} {game.help}
      </p>

      <ol className="levels" aria-label={`Levels of ${game.name}`}>
        {LEVELS.map((name, level) => {
          const { game: saved, record } = progress[level];
          const solved = Math.min(record.solved.length, DEALS_PER_LEVEL);

          return (
            <li key={name}>
              <a href={levelHref(id, level)}>
                <span className={cn("pip", { "is-red": isRed(suit) })} aria-hidden="true">
                  {RANK_LABELS[level]}
                  <SuitIcon suit={suit} />
                </span>
                <span className="name">
                  <strong>{name}</strong>
                  <span>{game.levels[level].terms}</span>
                </span>
                <span className="status">
                  {saved?.log && <em>Continue</em>}
                  {solved > 0 && (
                    <span>
                      {solved} of {DEALS_PER_LEVEL} won
                    </span>
                  )}
                </span>
              </a>
            </li>
          );
        })}
      </ol>

      <p className="promise">
        Every level has {DEALS_PER_LEVEL} deals, and every one of them can be won.
      </p>
    </div>
  );
};

export default Menu;
