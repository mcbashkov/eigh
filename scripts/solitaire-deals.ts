/**
 * Prepares the deals of a game: npx tsx scripts/solitaire-deals.ts freecell
 *
 * Only deals that the solver can win are used. Each is then played many times by a quick, careless
 * player, and how often that wins says how forgiving the deal is. Every level has a win rate to aim
 * for, so the levels get harder from first to last, across changes of the rules too.
 *
 * Every deal is written with the moves that win it, after replaying them through the rules.
 *
 * It takes several minutes for each set of rules. To spread that over processes, run it first with
 * the number of a level (npx tsx scripts/solitaire-deals.ts freecell 4): that prepares the
 * candidates for the rules of that level, and the run for the whole game picks them up.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRandom, decodeMoves, encodeMoves, replay, type Rules } from "@/lib/solitaire/core";
import { DEALS_PER_LEVEL, type GameId, GAMES, LEVELS } from "@/lib/solitaire/games";
import { search } from "@/lib/solitaire/solver";

const CACHE = "node_modules/.cache/solitaire-deals";

/**
 * Percentage of games that the careless player should win, from Easy up. In a game where even the
 * kindest deals are harder than that for the careless player, all of these shrink to match.
 */
const WIN_RATES = [95, 75, 55, 40, 25, 15, 8, 3, 1, 0];

/** Looks at this many shuffles, and then at more until there are enough winnable ones. */
const SEARCHES: Record<GameId, { shuffles: number; perLevel: number; budget: number }> = {
  klondike: { shuffles: 1500, perLevel: 150, budget: 30000 },
  freecell: { shuffles: 1500, perLevel: 150, budget: 60000 },
  spider: { shuffles: 500, perLevel: 120, budget: 60000 },
  pyramid: { shuffles: 1500, perLevel: 150, budget: 200000 },
};

/** A round hundred, so that wins are percentages. */
const CARELESS_GAMES = 100;
const CARELESS_STEPS = 400;
/** How far the careless player's judgement can be off, on the solver's own scale. */
const CARELESSNESS = 8;

interface Candidate {
  deal: string;
  /** Of a hundred careless games. */
  wins: number;
  /** How many positions the solver looked at. */
  visited: number;
}

interface Pool {
  found: Candidate[];
  dealt: number;
}

/** Plays whatever looks best at a glance, never looks ahead and gives up when going in circles. */
function carelessWins(rules: Rules, seed: number) {
  const { start, next, key, distance, isWon } = rules.search(rules.deal(seed));
  const random = createRandom(seed);
  let wins = 0;

  for (let game = 0; game < CARELESS_GAMES; game++) {
    const seen = new Set([key(start)]);
    let state = start;

    for (let step = 0; step < CARELESS_STEPS; step++) {
      if (isWon(state)) {
        wins++;
        break;
      }
      let best: { state: unknown; score: number } | null = null;
      for (const option of next(state)) {
        if (seen.has(key(option.state))) continue;
        const score = distance(option.state) + random() * CARELESSNESS;
        if (!best || score < best.score) best = { state: option.state, score };
      }
      if (!best) break;
      state = best.state;
      seen.add(key(state));
    }
  }

  return wins;
}

/** The levels that share their rules with this one. */
function sharing(id: GameId, level: number) {
  const { levels } = GAMES[id];
  const members = levels.flatMap(({ rules }, i) => (rules === levels[level].rules ? [i] : []));
  return { rules: levels[level].rules, members, first: members[0] };
}

/** Winnable deals for the rules of a level. Goes on from what an earlier run has found. */
function poolFor(id: GameId, level: number): Pool {
  const { rules, members, first } = sharing(id, level);
  const { shuffles, perLevel, budget } = SEARCHES[id];
  const file = `${CACHE}/${id}-${first + 1}.json`;
  const pool: Pool = existsSync(file)
    ? JSON.parse(readFileSync(file, "utf8"))
    : { found: [], dealt: 0 };

  while (pool.dealt < shuffles || pool.found.length < perLevel * members.length) {
    const seed = ++pool.dealt;
    const { line, visited } = search(rules.search(rules.deal(seed)), budget);
    if (!line) continue;
    const deal = `${seed} ${encodeMoves(rules, line)}`;
    pool.found.push({ deal, wins: carelessWins(rules, seed), visited });
  }

  mkdirSync(CACHE, { recursive: true });
  writeFileSync(file, JSON.stringify(pool));
  return pool;
}

const mean = (list: Candidate[], of: "wins" | "visited") =>
  list.reduce((sum, candidate) => sum + candidate[of], 0) / list.length;

const byKindness = (a: Candidate, b: Candidate) => b.wins - a.wins || a.visited - b.visited;

/**
 * Sorts the candidates from kind to mean and takes a run of them for each level, in order, so that
 * together they miss the wanted win rates by as little as possible. No level may be easier than
 * `ceiling`. Where many runs are equally good, the levels spread out over them.
 */
function choose({ found }: Pool, wanted: number[], ceiling: number): Candidate[][] {
  const sorted = found.slice().sort(byKindness);
  const last = sorted.length - DEALS_PER_LEVEL;
  const rates = Array.from({ length: last + 1 }, (_, at) =>
    mean(sorted.slice(at, at + DEALS_PER_LEVEL), "wins"),
  );

  // For each level the cheapest plan that starts it at a given place or later.
  let plans: { cost: number; starts: number[] }[] = [];
  for (let place = wanted.length - 1; place >= 0; place--) {
    const after = plans;
    const evenly = wanted.length === 1 ? last : (last * place) / (wanted.length - 1);
    const isFinal = place === wanted.length - 1;
    plans = [];

    for (let at = last; at >= 0; at--) {
      const rest = isFinal ? { cost: 0, starts: [] } : after[at + DEALS_PER_LEVEL];
      let plan = plans[at + 1];
      if (rest && rates[at] <= ceiling) {
        const miss = Math.abs(rates[at] - wanted[place]) + Math.abs(at - evenly) / 1e6;
        if (!plan || miss + rest.cost <= plan.cost) {
          plan = { cost: miss + rest.cost, starts: [at, ...rest.starts] };
        }
      }
      if (plan) plans[at] = plan;
    }
  }

  if (!plans[0]) throw new Error("Too few deals that are hard enough");
  return plans[0].starts.map((at) => sorted.slice(at, at + DEALS_PER_LEVEL));
}

function verify(rules: Rules, deal: string) {
  const [seed, line] = deal.split(" ");
  const tables = replay(rules, Number(seed), decodeMoves(rules, line) ?? []);
  if (!tables || !rules.isWon(tables[tables.length - 1])) throw new Error(`Not a win: ${deal}`);
}

const [id, only] = process.argv.slice(2) as [GameId, string?];

if (only) {
  poolFor(id, Number(only) - 1);
} else {
  const { levels } = GAMES[id];
  const output: string[][] = [];
  let scale = 1;
  let ceiling = 100;

  for (let level = 0; level < levels.length; level = output.length) {
    const { rules, members } = sharing(id, level);
    const pool = poolFor(id, level);
    if (level === 0) {
      const kindest = pool.found.slice().sort(byKindness).slice(0, DEALS_PER_LEVEL);
      scale = Math.min(1, mean(kindest, "wins") / WIN_RATES[0]);
    }

    const wanted = members.map((member) => WIN_RATES[member] * scale);
    for (const [place, deals] of choose(pool, wanted, ceiling).entries()) {
      deals.forEach(({ deal }) => verify(rules, deal));
      output.push(deals.map(({ deal }) => deal));
      ceiling = mean(deals, "wins");

      console.log(
        `${id} ${LEVELS[members[place]]}: ${levels[members[place]].terms}.`,
        `Careless play wins ${ceiling.toFixed(1)}%, the solver looked at`,
        `${mean(deals, "visited").toFixed(0)} positions, won ${pool.found.length} of ${pool.dealt}.`,
      );
    }
  }

  writeFileSync(`lib/solitaire/deals/${id}.json`, JSON.stringify(output, null, 2) + "\n");
}
