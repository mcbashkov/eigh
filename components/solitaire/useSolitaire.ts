import { useEffect, useReducer } from "react";
import {
  applyMove,
  canAutoFinish,
  cardName,
  deal,
  findHint,
  isLegal,
  isWon,
  movedCardIds,
  nextFinishMove,
  pileOf,
  randomSeed,
  replay,
  type DrawCount,
  type Game,
  type Move,
  type PileRef,
} from "@/lib/solitaire";
import { formatDuration } from "@/lib/utils";

const STORAGE_KEY = "eigh:solitaire:v1";
const FINISH_STEP_MS = 90;

export interface Stats {
  played: number;
  won: number;
  bestTime: number | null;
}

interface SavedGame {
  seed: number;
  draw: DrawCount;
  log: Move[];
  elapsed: number;
  counted: boolean;
  stats: Stats;
}

interface Message {
  text: string;
  /** Quiet messages are read out by screen readers but not shown. */
  quiet: boolean;
}

export interface SolitaireState extends Omit<SavedGame, "log"> {
  log: Move[];
  /** Every position so far; the last one is on the table. */
  states: Game[];
  /** Cards that changed place in the latest step, drawn above the others while they travel. */
  moved: string[];
  hint: Move | null;
  message: Message | null;
  finishing: boolean;
}

export type SolitaireAction =
  | { type: "play"; move: Move }
  | { type: "undo" }
  | { type: "hint" }
  | { type: "say"; text: string }
  | { type: "settle"; ids: string[] }
  | { type: "new"; seed: number; draw: DrawCount }
  | { type: "restart" }
  | { type: "finish" }
  | { type: "finishStep" }
  | { type: "tick" };

export const currentGame = (state: SolitaireState) => state.states[state.states.length - 1];

function pileName(ref: PileRef) {
  if (ref.type === "tableau") return `column ${ref.index + 1}`;
  return ref.type === "foundation" ? "its foundation" : `the ${ref.type}`;
}

function describe(game: Game, move: Move) {
  if (move.kind === "draw") return "Draw from the stock";
  if (move.kind === "recycle") return "Turn the waste back over";

  const source = pileOf(game, move.from);
  return `${cardName(source[source.length - move.count])} to ${pileName(move.to)}`;
}

function announce(before: Game, after: Game, move: Move) {
  if (move.kind === "recycle") return "Waste turned back over";
  if (move.kind === "draw") return `${cardName(after.waste[after.waste.length - 1])} on the waste`;

  const uncovered = pileOf(after, move.from);
  const turned =
    move.from.type === "tableau" &&
    uncovered.length > 0 &&
    !pileOf(before, move.from)[uncovered.length - 1].faceUp;

  return (
    describe(before, move) +
    (turned ? `. Turned over ${cardName(uncovered[uncovered.length - 1])}` : "")
  );
}

function fresh(
  seed: number,
  draw: DrawCount,
  stats: Stats,
  previous?: SolitaireState,
): SolitaireState {
  const game = deal(seed);

  return {
    seed,
    draw,
    stats,
    log: [],
    states: [game],
    moved: previous ? movedCardIds(currentGame(previous), game) : [],
    elapsed: 0,
    counted: false,
    hint: null,
    message: null,
    finishing: false,
  };
}

function play(state: SolitaireState, move: Move): SolitaireState {
  const before = currentGame(state);
  if (isWon(before) || !isLegal(before, move)) return state;

  const after = applyMove(before, move);
  const won = isWon(after);
  const stats = { ...state.stats };

  // A deal counts as played from its first move, and only once however often it is undone.
  if (!state.counted) stats.played += 1;
  if (won) {
    stats.won += 1;
    stats.bestTime = Math.min(stats.bestTime ?? Infinity, state.elapsed);
  }

  return {
    ...state,
    stats,
    counted: true,
    log: [...state.log, move],
    states: [...state.states, after],
    moved: movedCardIds(before, after),
    hint: null,
    message: {
      text: won
        ? `You won in ${formatDuration(state.elapsed)} with ${state.log.length + 1} moves`
        : announce(before, after, move),
      quiet: true,
    },
    finishing: state.finishing && !won,
  };
}

function reducer(state: SolitaireState, action: SolitaireAction): SolitaireState {
  const game = currentGame(state);

  switch (action.type) {
    case "play":
      return state.finishing ? state : play(state, action.move);

    case "undo": {
      if (state.log.length === 0 || isWon(game)) return state;
      const states = state.states.slice(0, -1);

      return {
        ...state,
        states,
        log: state.log.slice(0, -1),
        moved: movedCardIds(game, states[states.length - 1]),
        hint: null,
        message: { text: "Move undone", quiet: true },
        finishing: false,
      };
    }

    case "hint": {
      if (state.finishing || isWon(game)) return state;
      const hint = findHint(game, state.draw);
      const text = hint
        ? `Try this: ${describe(game, hint)}.`
        : "No useful move in sight. Undo a few moves or start a new game.";

      return { ...state, hint, message: { text, quiet: false } };
    }

    case "say":
      return { ...state, hint: null, message: { text: action.text, quiet: false } };

    case "settle":
      return { ...state, moved: action.ids };

    case "new":
      return fresh(action.seed, action.draw, state.stats, state);

    case "restart":
      // The same deal again is the same game, so it is not counted twice unless it was won.
      return {
        ...fresh(state.seed, state.draw, state.stats, state),
        counted: state.counted && !isWon(game),
      };

    case "finish":
      return canAutoFinish(game, state.draw) ? { ...state, finishing: true, hint: null } : state;

    case "finishStep": {
      const move = state.finishing ? nextFinishMove(game) : null;
      return move ? play(state, move) : { ...state, finishing: false };
    }

    case "tick":
      return { ...state, elapsed: state.elapsed + 1 };
  }
}

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

function readSaved(): Partial<SavedGame> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") ?? {};
  } catch {
    return {};
  }
}

function replaySaved({ seed, log }: Partial<SavedGame>): Game[] | null {
  try {
    return isCount(seed) && Array.isArray(log) ? replay(seed, log) : null;
  } catch {
    // The log holds something that isn't a move.
    return null;
  }
}

function load(): SolitaireState {
  const saved = readSaved();
  const draw: DrawCount = saved.draw === 3 ? 3 : 1;
  const stats: Stats = {
    played: isCount(saved.stats?.played) ? saved.stats.played : 0,
    won: isCount(saved.stats?.won) ? saved.stats.won : 0,
    bestTime: isCount(saved.stats?.bestTime) ? saved.stats.bestTime : null,
  };
  const states = replaySaved(saved);

  // A finished or unreadable game gives way to a new deal; the record is kept.
  if (!states || isWon(states[states.length - 1])) return fresh(randomSeed(), draw, stats);

  return {
    ...fresh(saved.seed!, draw, stats),
    log: saved.log!,
    states,
    elapsed: isCount(saved.elapsed) ? saved.elapsed : 0,
    counted: Boolean(saved.counted),
  };
}

/** Runs one game and keeps it in this browser. Browser only: the first render reads localStorage. */
export function useSolitaire() {
  const [state, dispatch] = useReducer(reducer, undefined, load);
  const game = currentGame(state);
  const won = isWon(game);
  const { seed, draw, log, elapsed, counted, stats, finishing } = state;

  useEffect(() => {
    const saved: SavedGame = { seed, draw, log, elapsed, counted, stats };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    } catch {
      // Storage can be full or blocked. The game still works, it just isn't remembered.
    }
  }, [seed, draw, log, elapsed, counted, stats]);

  // The clock starts with the first move and stands still while the tab is hidden.
  const running = log.length > 0 && !won;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      if (!document.hidden) dispatch({ type: "tick" });
    }, 1000);

    return () => clearInterval(timer);
  }, [running, seed]);

  useEffect(() => {
    if (!finishing) return;
    const timer = setTimeout(() => dispatch({ type: "finishStep" }), FINISH_STEP_MS);

    return () => clearTimeout(timer);
  }, [finishing, log]);

  return {
    state,
    dispatch,
    game,
    won,
    canUndo: log.length > 0 && !won,
    canFinish: !finishing && canAutoFinish(game, draw),
  };
}
