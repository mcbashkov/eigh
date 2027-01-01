"use client";

import React, { useEffect, useState } from "react";
import { ChevronsUp, Lightbulb, Plus, Undo2 } from "lucide-react";
import Board from "@/components/solitaire/Board";
import NewGameDialog from "@/components/solitaire/NewGameDialog";
import { useSolitaire } from "@/components/solitaire/useSolitaire";
import type { DrawCount } from "@/lib/solitaire";
import { dealWinnable } from "@/lib/solitaire-solver";
import { cn, formatDuration } from "@/lib/utils";

const HELP = "Every deal can be won. Tap a card to move it, or drag it where you want it.";

const Solitaire = () => {
  const { state, dispatch, game, won, canUndo, canFinish } = useSolitaire();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const { draw, elapsed, finishing, hint, log, message, moved, stats } = state;

  const startNewGame = (count: DrawCount) => {
    dispatch({ type: "new", ...dealWinnable(count), draw: count });
    setIsDialogOpen(false);
  };

  const restart = () => {
    dispatch({ type: "restart" });
    setIsDialogOpen(false);
  };

  const turnsStock = game.stock.length > 0;
  useEffect(() => {
    if (isDialogOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (event.altKey) return;

      if (event.ctrlKey || event.metaKey) {
        if (key !== "z" || event.shiftKey) return;
        event.preventDefault();
        dispatch({ type: "undo" });
      } else if (key === "u") dispatch({ type: "undo" });
      else if (key === "h") dispatch({ type: "hint" });
      else if (key === "d") {
        dispatch({
          type: "play",
          move: turnsStock ? { kind: "draw", count: draw } : { kind: "recycle" },
        });
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [dispatch, draw, isDialogOpen, turnsStock]);

  return (
    <div id="solitaire">
      <div className="toolbar">
        <h1>Solitaire</h1>

        <dl>
          <div>
            <dt>Time</dt>
            <dd>{formatDuration(elapsed)}</dd>
          </div>
          <div>
            <dt>Moves</dt>
            <dd>{log.length}</dd>
          </div>
        </dl>

        <div className="actions">
          <button type="button" disabled={!canUndo} onClick={() => dispatch({ type: "undo" })}>
            <Undo2 aria-hidden="true" />
            Undo
          </button>
          <button
            type="button"
            disabled={won || finishing}
            onClick={() => dispatch({ type: "hint" })}
          >
            <Lightbulb aria-hidden="true" />
            Hint
          </button>
          <button type="button" onClick={() => setIsDialogOpen(true)}>
            <Plus aria-hidden="true" />
            New game
          </button>
        </div>
      </div>

      <div className={cn("relative", { "is-won": won })}>
        <Board
          game={game}
          draw={draw}
          moved={moved}
          hint={hint}
          locked={won || finishing}
          dispatch={dispatch}
        />

        {canFinish && (
          <button type="button" className="finish" onClick={() => dispatch({ type: "finish" })}>
            <ChevronsUp aria-hidden="true" />
            Finish game
          </button>
        )}

        {won && (
          <div className="victory">
            <h2>You won</h2>
            <p>
              {formatDuration(elapsed)} on the clock and {log.length} moves
              {stats.won > 1 && stats.bestTime === elapsed && ", your fastest game yet"}.
            </p>
            <button type="button" onClick={() => startNewGame(draw)}>
              Deal again
            </button>
          </div>
        )}
      </div>

      <div className="notes">
        <p>{message && !message.quiet ? message.text : !won && HELP}</p>
        <p role="status" className="sr-only">
          {message?.text}
        </p>
        {stats.played > 0 && (
          <p>
            Won {stats.won} of {stats.played}
            {stats.bestTime !== null && `, fastest ${formatDuration(stats.bestTime)}`}
          </p>
        )}
      </div>

      <details className="shortcuts">
        <summary>Keyboard shortcuts</summary>
        <ul>
          <li>
            <kbd>D</kbd> draws from the stock, <kbd>U</kbd> undoes, <kbd>H</kbd> gives a hint.
          </li>
          <li>
            Arrow keys walk from card to card. <kbd>Enter</kbd> moves the card you are on.
          </li>
          <li>
            <kbd>1</kbd> to <kbd>7</kbd> send it to that column, <kbd>F</kbd> to its foundation.
          </li>
        </ul>
      </details>

      <NewGameDialog
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        inProgress={log.length > 0 && !won}
        onNewGame={startNewGame}
        onRestart={restart}
      />
    </div>
  );
};

export default Solitaire;
