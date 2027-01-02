import React, { useCallback, useEffect, useState } from "react";
import { ArrowLeft, ChevronsUp, Lightbulb, Plus, Undo2 } from "lucide-react";
import Board from "@/components/solitaire/Board";
import NewDealDialog from "@/components/solitaire/NewDealDialog";
import { useGame } from "@/components/solitaire/useGame";
import { levelHref, menuHref } from "@/components/solitaire/useView";
import { loadDeals, readDeal } from "@/lib/solitaire/deals";
import { type GameId, GAMES, LEVELS } from "@/lib/solitaire/games";
import { cn, formatDuration } from "@/lib/utils";

interface LevelProps {
  id: GameId;
  level: number;
}

const Title = ({ id, level }: LevelProps) => (
  <div className="title">
    <a href={menuHref(id)}>
      <ArrowLeft aria-hidden="true" />
      Menu
    </a>
    <h1>
      {GAMES[id].name} <span>{LEVELS[level]}</span>
    </h1>
  </div>
);

/** One level, once its deals are here. */
const GameView = ({ id, level }: LevelProps) => {
  const [deals, setDeals] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(
    () =>
      loadDeals(id).then(
        (levels) => setDeals(levels[level]),
        () => setFailed(true),
      ),
    [id, level],
  );
  useEffect(() => {
    load();
  }, [load]);

  // The last levels are far down the menu on a phone. The table starts at the top.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  if (deals) return <Level id={id} level={level} deals={deals} />;

  return (
    <>
      <div className="toolbar">
        <Title id={id} level={level} />
      </div>
      <div className={cn("felt", { "animate-pulse": !failed })} aria-busy={!failed}>
        {failed && (
          <div className="failure" role="alert">
            <p>The cards didn&apos;t load. Check your connection and try again.</p>
            <button
              type="button"
              onClick={() => {
                setFailed(false);
                load();
              }}
            >
              Try again
            </button>
          </div>
        )}
      </div>
    </>
  );
};

const Level = ({ id, level, deals }: LevelProps & { deals: string[] }) => {
  const game = useGame({ id, level, deals });
  const { state, dispatch, table, won, locked, canUndo, hint, nextDeal, restart } = game;
  const { rules, seed, elapsed, log, message, moved, record, selected } = state;
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  const number = deals.findIndex((deal) => readDeal(deal).seed === seed) + 1;
  const inProgress = log.length > 0 && !won;
  const redeals = rules.redeals ?? Infinity;
  const hasNextLevel = level + 1 < LEVELS.length;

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
      else if (key === "h") hint();
      else if (key === "d") dispatch({ type: "play", move: { kind: "stock" } });
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [dispatch, hint, isDialogOpen]);

  return (
    <>
      <div className="toolbar">
        <Title id={id} level={level} />

        <dl>
          {redeals < Infinity && (
            <div>
              <dt>Redeals</dt>
              <dd>{redeals - table.turns}</dd>
            </div>
          )}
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
          <button type="button" disabled={locked} onClick={hint}>
            <Lightbulb aria-hidden="true" />
            Hint
          </button>
          <button type="button" onClick={() => (inProgress ? setIsDialogOpen(true) : nextDeal())}>
            <Plus aria-hidden="true" />
            New deal
          </button>
        </div>
      </div>

      <div className={cn("playfield", { "is-won": won })}>
        <Board
          label={`${GAMES[id].name} table`}
          rules={rules}
          table={table}
          moved={moved}
          hint={state.hint}
          selected={selected}
          locked={locked}
          dispatch={dispatch}
        />

        {game.canFinish && (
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
              {record.won > 1 && record.bestTime === elapsed && ", your fastest game yet"}.
            </p>
            <div>
              <button type="button" onClick={nextDeal}>
                Next deal
              </button>
              {hasNextLevel && <a href={levelHref(id, level + 1)}>Try {LEVELS[level + 1]}</a>}
            </div>
          </div>
        )}
      </div>

      <div className="notes">
        <p>{message && !message.quiet ? message.text : !won && GAMES[id].help}</p>
        <p role="status" className="sr-only">
          {message?.text}
        </p>
        <p>
          {number > 0 && `Deal ${number} of ${deals.length}`}
          {record.played > 0 &&
            `${number > 0 ? ". " : ""}Won ${record.won} of ${record.played}${
              record.bestTime === null ? "" : `, fastest ${formatDuration(record.bestTime)}`
            }`}
        </p>
      </div>

      <details className="shortcuts">
        <summary>Keyboard shortcuts</summary>
        <ul>
          <li>
            <kbd>U</kbd> undoes, <kbd>H</kbd> gives a hint
            {"stock" in table.piles && (
              <>
                , <kbd>D</kbd> {id === "spider" ? "deals a new row" : "draws from the stock"}
              </>
            )}
            .
          </li>
          <li>
            Arrow keys walk from card to card. <kbd>Enter</kbd>{" "}
            {rules.inPairs ? "picks the card you are on." : "moves the card you are on."}
          </li>
          {!rules.inPairs && (
            <li>
              <kbd>1</kbd> to <kbd>{rules.columns % 10}</kbd> send it to that column
              {id !== "spider" && (
                <>
                  , <kbd>F</kbd> to its foundation
                </>
              )}
              {"c0" in table.piles && (
                <>
                  , <kbd>C</kbd> to a free cell
                </>
              )}
              .
            </li>
          )}
        </ul>
      </details>

      <NewDealDialog
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        onNextDeal={nextDeal}
        onRestart={restart}
      />
    </>
  );
};

export default GameView;
