import { useEffect, useMemo, useReducer } from "react";
import { type LevelRecord, readLevel, writeLevel } from "@/components/solitaire/storage";
import {
  cardName,
  currentTable,
  decodeMoves,
  encodeMoves,
  isSameMove,
  type Move,
  movedCardIds,
  type PileId,
  replay,
  type Rules,
  type Table,
  topOf,
} from "@/lib/solitaire/core";
import { readDeal } from "@/lib/solitaire/deals";
import { type GameId, GAMES } from "@/lib/solitaire/games";
import { search } from "@/lib/solitaire/solver";
import { formatDuration } from "@/lib/utils";

const FINISH_STEP_MS = 90;
/** More steps than any game needs to play itself out, trips through the stock included. */
const FINISH_LIMIT = 1000;
const HINT_BUDGET = 60000;
const HINT_MS = 1000;
/** How long to look for a nearer way back once no win was found. */
const WAY_BACK_MS = 900;

interface Message {
  text: string;
  /** Quiet messages are read out by screen readers but not shown. */
  quiet: boolean;
}

/** Moves that win, and how many moves into the game they start. */
interface WinningLine {
  moves: Move[];
  at: number;
}

interface GameState {
  rules: Rules;
  deals: string[];
  seed: number;
  log: Move[];
  /** Every position so far; the last one is on the table. */
  tables: Table[];
  /** The latest position known to be winnable, which every deal is to begin with. */
  line: WinningLine | null;
  elapsed: number;
  counted: boolean;
  record: LevelRecord;
  /** Cards that changed place in the latest step, drawn above the others while they travel. */
  moved: string[];
  hint: Move | null;
  /** A card waiting for its partner, in games that ask for one. */
  selected: PileId | null;
  message: Message | null;
  finishing: boolean;
}

export type GameAction =
  | { type: "play"; move: Move }
  | { type: "undo" }
  | { type: "advise"; line: WinningLine | null }
  | { type: "select"; pile: PileId | null; text?: string }
  | { type: "say"; text: string }
  | { type: "settle"; ids: string[] }
  | { type: "deal"; seed: number }
  | { type: "finish" }
  | { type: "finishStep" }
  | { type: "tick" };

function pileName(pile: PileId) {
  if (pile[0] === "t") return `column ${Number(pile.slice(1)) + 1}`;
  if (pile[0] === "c") return "a free cell";
  return pile[0] === "f" ? "its foundation" : `the ${pile}`;
}

function describe({ piles }: Table, move: Move) {
  if (move.kind === "stock") {
    if (piles.stock.length === 0) return "turn the waste back over";
    return "waste" in piles ? "draw from the stock" : "deal a new row from the stock";
  }

  const card = cardName(piles[move.from][piles[move.from].length - move.count]);
  if (move.to === "done") return `take away the ${card}`;
  if ("done" in piles) return `pair the ${card} with the ${cardName(topOf(piles[move.to])!)}`;
  return `move the ${card} to ${pileName(move.to)}`;
}

function announce(before: Table, after: Table, move: Move) {
  if (move.kind === "stock") {
    const top = after.piles.waste && topOf(after.piles.waste);
    if (top) return `${cardName(top)} on the waste`;
    return "waste" in after.piles ? "Waste turned back over" : "New row dealt";
  }

  const left = after.piles[move.from];
  const turned = topOf(left);
  const wasHidden = turned && !before.piles[move.from][left.length - 1].faceUp;
  return `Done: ${describe(before, move)}${wasHidden ? `. Turned over ${cardName(turned)}` : ""}`;
}

function winsFrom(rules: Rules, table: Table, moves: Move[]) {
  let at = table;
  for (const move of moves) {
    if (!rules.isLegal(at, move)) return false;
    at = rules.apply(at, move);
  }
  return rules.isWon(at);
}

/**
 * The rest of a winning line after a move, if it survives the move. It does when the move is the
 * next one, or the same but for the choice between two empty piles, or comes early, or is harmless.
 */
function follow(rules: Rules, after: Table, line: Move[], move: Move): Move[] | null {
  const [next, ...rest] = line;
  if (!next || isSameMove(next, move)) return rest;

  const options = [rest];
  if (next.kind === "move" && move.kind === "move" && next.from === move.from) {
    const swap = (pile: PileId) => (pile === next.to ? move.to : pile === move.to ? next.to : pile);
    options.push(
      rest.map((m) => (m.kind === "move" ? { ...m, from: swap(m.from), to: swap(m.to) } : m)),
    );
  }
  // In Pyramid either card of a pair can come first.
  const later = line.findIndex(
    (m) =>
      isSameMove(m, move) ||
      (m.kind === "move" && move.kind === "move" && m.from === move.to && m.to === move.from),
  );
  if (later > 0) options.push(line.filter((_, index) => index !== later));
  options.push(line);

  return options.find((option) => winsFrom(rules, after, option)) ?? null;
}

const firstLine = (rules: Rules, deals: string[], seed: number): WinningLine | null => {
  const deal = deals.map(readDeal).find((entry) => entry.seed === seed);
  const moves = deal && decodeMoves(rules, deal.line);
  return moves ? { moves, at: 0 } : null;
};

type Fresh = Pick<GameState, "rules" | "deals" | "seed" | "record"> & { previous?: Table };

function fresh({ rules, deals, seed, record, previous }: Fresh): GameState {
  const table = rules.deal(seed);

  return {
    rules,
    deals,
    seed,
    record,
    log: [],
    tables: [table],
    line: firstLine(rules, deals, seed),
    elapsed: 0,
    counted: false,
    moved: previous ? movedCardIds(previous, table) : [],
    hint: null,
    selected: null,
    message: null,
    finishing: false,
  };
}

function play(state: GameState, move: Move): GameState {
  const { rules, line, log, seed } = state;
  const before = currentTable(state.tables);
  if (rules.isWon(before) || !rules.isLegal(before, move)) return state;

  const after = rules.apply(before, move);
  const won = rules.isWon(after);
  const record = { ...state.record };
  const rest = line?.at === log.length ? follow(rules, after, line.moves, move) : null;

  // A deal counts as played from its first move, and only once however often it is undone.
  if (!state.counted) record.played += 1;
  if (won) {
    record.won += 1;
    record.bestTime = Math.min(record.bestTime ?? Infinity, state.elapsed);
    if (!record.solved.includes(seed)) record.solved = [...record.solved, seed];
  }

  return {
    ...state,
    record,
    counted: true,
    log: [...log, move],
    tables: [...state.tables, after],
    line: rest ? { moves: rest, at: log.length + 1 } : line,
    moved: movedCardIds(before, after),
    hint: null,
    selected: null,
    message: {
      text: won
        ? `You won in ${formatDuration(state.elapsed)} with ${log.length + 1} moves`
        : announce(before, after, move),
      quiet: true,
    },
    finishing: state.finishing && !won,
  };
}

function reducer(state: GameState, action: GameAction): GameState {
  const { rules, log, tables, line } = state;
  const table = currentTable(tables);

  switch (action.type) {
    case "play":
      return state.finishing ? state : play(state, action.move);

    case "undo": {
      if (log.length === 0 || rules.isWon(table)) return state;
      const left = log.length - 1;

      return {
        ...state,
        tables: tables.slice(0, -1),
        log: log.slice(0, -1),
        line: line && line.at > left ? { moves: [log[left], ...line.moves], at: left } : line,
        moved: movedCardIds(table, tables[left]),
        hint: null,
        selected: null,
        message: { text: "Move undone", quiet: true },
        finishing: false,
      };
    }

    case "advise": {
      if (!action.line) {
        const text = "No way to win this deal was found. Try another one.";
        return { ...state, message: { text, quiet: false } };
      }
      const { moves, at } = action.line;
      const undos = log.length - at;
      const text =
        undos === 0
          ? `Try this: ${describe(table, moves[0])}.`
          : `No way to win from here was found. Undo ${undos === 1 ? "1 move" : `${undos} moves`} and you are back in a game you can win.`;

      return {
        ...state,
        line: action.line,
        hint: undos === 0 ? moves[0] : null,
        selected: null,
        message: { text, quiet: false },
      };
    }

    case "select":
      return {
        ...state,
        selected: action.pile,
        hint: null,
        message: action.text ? { text: action.text, quiet: false } : null,
      };

    case "say":
      return {
        ...state,
        hint: null,
        selected: null,
        message: { text: action.text, quiet: false },
      };

    case "settle":
      return { ...state, moved: action.ids };

    case "deal": {
      const next = fresh({ ...state, seed: action.seed, previous: table });
      // The same deal again is the same game, so it is not counted twice unless it was won.
      const again = action.seed === state.seed && !rules.isWon(table);
      return { ...next, counted: again && state.counted };
    }

    case "finish":
      return { ...state, finishing: canFinish(rules, table), hint: null, selected: null };

    case "finishStep": {
      const move = state.finishing ? (rules.finishMove?.(table) ?? null) : null;
      return move ? play(state, move) : { ...state, finishing: false };
    }

    case "tick":
      return { ...state, elapsed: state.elapsed + 1 };
  }
}

function canFinish(rules: Rules, table: Table) {
  let at = table;
  for (let step = 0; step < FINISH_LIMIT && !rules.isWon(at); step++) {
    const move = rules.finishMove?.(at);
    if (!move) return false;
    at = rules.apply(at, move);
  }
  return rules.isWon(at) && at !== table;
}

/** A winning line from here or, failing that, from as late a position as can be found in time. */
function findLine({ rules, tables, line }: GameState): WinningLine | null {
  const now = tables.length - 1;
  if (line?.at === now) return line;

  const solve = (at: number, ms: number): WinningLine | null => {
    const deadline = performance.now() + ms;
    const { line: moves } = search(rules.search(tables[at]), HINT_BUDGET, deadline);
    return moves && { moves, at };
  };

  const fromHere = solve(now, HINT_MS);
  if (fromHere) return fromHere;

  let best = line ?? solve(0, HINT_MS);
  let lost = now;
  const stop = performance.now() + WAY_BACK_MS;
  while (best && lost - best.at > 1 && performance.now() < stop) {
    const middle = Math.floor((best.at + lost) / 2);
    const found = solve(middle, HINT_MS / 4);
    if (found) best = found;
    else lost = middle;
  }

  return best;
}

/** The next deal that has not been won yet, or simply the next one when all of them have. */
function nextSeed(deals: string[], solved: number[], after: number | null) {
  const seeds = deals.map((deal) => readDeal(deal).seed);
  const start = after === null ? 0 : seeds.indexOf(after) + 1;
  const order = [...seeds.slice(start), ...seeds.slice(0, start)];
  return order.find((seed) => !solved.includes(seed)) ?? order[0];
}

interface Start {
  id: GameId;
  level: number;
  deals: string[];
}

function load({ id, level, deals }: Start): GameState {
  const { rules } = GAMES[id].levels[level];
  const { game, record } = readLevel(id, level);
  const log = game && decodeMoves(rules, game.log);
  const tables = game && log && replay(rules, game.seed, log);

  if (!tables) {
    return fresh({ rules, deals, seed: nextSeed(deals, record.solved, null), record });
  }

  const state = fresh({ rules, deals, seed: game.seed, record });
  const line = state.line && { ...state.line };
  while (line && line.at < log.length) {
    const rest = follow(rules, tables[line.at + 1], line.moves, log[line.at]);
    if (!rest) break;
    line.moves = rest;
    line.at++;
  }

  return { ...state, log, tables, line, elapsed: game.elapsed, counted: game.counted };
}

/** Runs one level and keeps it in this browser. Browser only: the first render reads storage. */
export function useGame(start: Start) {
  const { id, level, deals } = start;
  const [state, dispatch] = useReducer(reducer, start, load);
  const { rules, seed, log, elapsed, counted, record, finishing, tables } = state;
  const table = currentTable(tables);
  const won = rules.isWon(table);

  useEffect(() => {
    const game = won ? null : { seed, log: encodeMoves(rules, log), elapsed, counted };
    writeLevel(id, level, game, record);
  }, [id, level, rules, seed, log, elapsed, counted, record, won]);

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

  const finishable = useMemo(() => !won && canFinish(rules, table), [rules, table, won]);

  return {
    state,
    dispatch,
    table,
    won,
    locked: won || finishing,
    canUndo: log.length > 0 && !won,
    canFinish: finishable && !finishing,
    hint: () => {
      if (!won && !finishing) dispatch({ type: "advise", line: findLine(state) });
    },
    nextDeal: () => dispatch({ type: "deal", seed: nextSeed(deals, record.solved, seed) }),
    restart: () => dispatch({ type: "deal", seed }),
  };
}
