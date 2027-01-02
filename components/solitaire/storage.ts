import { currentTable, encodeMoves, type Move, replay } from "@/lib/solitaire/core";
import { GAME_IDS, type GameId, GAMES } from "@/lib/solitaire/games";

/** What is kept in this browser: one unfinished game and one record for every level. */

const STORAGE_KEY = "eigh:solitaire:v2";
/** From when there was only Klondike, drawing one or three. */
const FIRST_STORAGE_KEY = "eigh:solitaire:v1";

export interface SavedGame {
  seed: number;
  /** The moves so far, as `encodeMoves` writes them. */
  log: string;
  elapsed: number;
  /** Whether this game is already in the record as played. */
  counted: boolean;
}

export interface LevelRecord {
  played: number;
  won: number;
  bestTime: number | null;
  /** Seeds of the deals that have been won. */
  solved: number[];
}

type LevelKey = `${GameId}-${number}`;

interface Store {
  /** The game that was played last, where the menu opens. */
  last?: GameId;
  games: Partial<Record<LevelKey, SavedGame>>;
  records: Partial<Record<LevelKey, LevelRecord>>;
}

/** Levels count from 1 here and in the address, as they do for people. */
export const levelKey = (id: GameId, level: number): LevelKey => `${id}-${level + 1}`;

const NO_RECORD: LevelRecord = { played: 0, won: 0, bestTime: null, solved: [] };

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

/** Stands in when storage is blocked or full: the games work, they just aren't remembered. */
let memory: Store = { games: {}, records: {} };

function parse(key: string) {
  const value = JSON.parse(localStorage.getItem(key) ?? "null");
  return typeof value === "object" ? value : null;
}

interface FirstPile {
  type: string;
  index?: number;
}

/** Moves the one game and record of the first version to the level with the same rules. */
function convertFirstVersion(): Store {
  const store: Store = { games: {}, records: {} };
  const first = parse(FIRST_STORAGE_KEY);
  if (!first) return store;

  const level = first.draw === 3 ? 3 : 0;
  const key = levelKey("klondike", level);
  const { played, won, bestTime } = first.stats ?? {};
  store.records[key] = {
    played: isCount(played) ? played : 0,
    won: isCount(won) ? won : 0,
    bestTime: isCount(bestTime) ? bestTime : null,
    solved: [],
  };

  const pile = ({ type, index }: FirstPile) =>
    type === "tableau" || type === "foundation" ? `${type[0]}${index}` : type;

  if (isCount(first.seed) && Array.isArray(first.log) && first.log.length > 0) {
    try {
      const moves = first.log.map(
        (move: { kind: string; from: FirstPile; to: FirstPile; count: number }): Move =>
          move.kind === "move"
            ? { kind: "move", from: pile(move.from), to: pile(move.to), count: move.count }
            : { kind: "stock" },
      );
      const { rules } = GAMES.klondike.levels[level];
      const tables = replay(rules, first.seed, moves);
      if (tables && !rules.isWon(currentTable(tables))) {
        store.games[key] = {
          seed: first.seed,
          log: encodeMoves(rules, moves),
          elapsed: isCount(first.elapsed) ? first.elapsed : 0,
          counted: Boolean(first.counted),
        };
      }
    } catch {
      // The log holds something that isn't a move. The record is still good.
    }
  }

  return store;
}

function readStore(): Store {
  try {
    const store = parse(STORAGE_KEY) ?? convertFirstVersion();
    return { ...store, games: store.games ?? {}, records: store.records ?? {} };
  } catch {
    return memory;
  }
}

export const readLast = () => GAME_IDS.find((id) => id === readStore().last);

export function readLevel(id: GameId, level: number) {
  const { games, records } = readStore();
  const key = levelKey(id, level);
  const game = games[key];
  const record = { ...NO_RECORD, ...records[key] };

  return {
    game: game && isCount(game.seed) && typeof game.log === "string" ? game : null,
    record: { ...record, solved: Array.isArray(record.solved) ? record.solved : [] },
  };
}

/** Saves a level. Without a game, the next visit starts a new one. */
export function writeLevel(id: GameId, level: number, game: SavedGame | null, record: LevelRecord) {
  const store = readStore();
  const key = levelKey(id, level);
  memory = {
    last: id,
    games: { ...store.games, [key]: game ?? undefined },
    records: { ...store.records, [key]: record },
  };

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(memory));
  } catch {
    // See `memory`.
  }
}
