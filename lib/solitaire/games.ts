import type { Rules } from "@/lib/solitaire/core";
import { freecell } from "@/lib/solitaire/freecell";
import { klondike } from "@/lib/solitaire/klondike";
import { pyramid } from "@/lib/solitaire/pyramid";
import { spider } from "@/lib/solitaire/spider";

export const LEVELS = [
  "Easy",
  "Medium",
  "Hard",
  "Expert",
  "Nightmare",
  "Master",
  "Grandmaster",
  "#worldcupgrandmaster",
  "Crazy grandmaster",
  "Almost impossible (but solvable)",
];

export const DEALS_PER_LEVEL = 50;

export const GAME_IDS = ["klondike", "freecell", "spider", "pyramid"] as const;
export type GameId = (typeof GAME_IDS)[number];

interface Level {
  rules: Rules;
  /** What sets this level apart. */
  terms: string;
}

export interface Game {
  name: string;
  goal: string;
  help: string;
  levels: Level[];
}

const TIERS: Record<number, string[]> = {
  2: ["kinder deals", "meaner deals"],
  3: ["kinder deals", "average deals", "meaner deals"],
};

/** Levels with the same rules, told apart by how much their deals forgive. */
const tiers = ({ rules, terms }: Level, count: 2 | 3): Level[] =>
  TIERS[count].map((deals) => ({ rules, terms: `${terms}, ${deals}` }));

const SUIT_COUNTS = { 1: "One suit", 2: "Two suits", 3: "Three suits", 4: "Four suits" };

const klondikeLevel = (draw: 1 | 3, turns: number, terms: string): Level => ({
  rules: klondike({ draw, turns }),
  terms,
});
const freecellLevel = (cells: number): Level => ({
  rules: freecell({ cells }),
  terms: cells === 0 ? "No free cells" : cells === 1 ? "1 free cell" : `${cells} free cells`,
});
const spiderLevel = (suits: 1 | 2 | 3 | 4): Level => ({
  rules: spider({ suits }),
  terms: SUIT_COUNTS[suits],
});
const pyramidLevel = (turns: number, terms: string): Level => ({
  rules: pyramid({ turns }),
  terms,
});

export const GAMES: Record<GameId, Game> = {
  klondike: {
    name: "Klondike",
    goal: "Build each suit up from ace to king.",
    help: "Stack cards downwards in alternating colors. Only a king fills an empty column.",
    levels: [
      ...tiers(klondikeLevel(1, Infinity, "Draw one"), 3),
      ...tiers(klondikeLevel(3, Infinity, "Draw three"), 3),
      klondikeLevel(3, 2, "Draw three, 3 times through the stock"),
      ...tiers(klondikeLevel(3, 1, "Draw three, twice through the stock"), 2),
      klondikeLevel(3, 0, "Draw three, once through the stock"),
    ],
  },
  freecell: {
    name: "FreeCell",
    goal: "Build each suit up from ace to king, with every card in view.",
    help: "Stack cards downwards in alternating colors. Free cells hold one card each.",
    levels: [
      ...tiers(freecellLevel(4), 3),
      ...tiers(freecellLevel(3), 2),
      ...tiers(freecellLevel(2), 2),
      ...tiers(freecellLevel(1), 2),
      freecellLevel(0),
    ],
  },
  spider: {
    name: "Spider",
    goal: "Clear eight runs from king to ace, each in one suit.",
    help: "Stack cards downwards in any suit. Only runs of one suit move together.",
    levels: [
      ...tiers(spiderLevel(1), 2),
      ...tiers(spiderLevel(2), 3),
      ...tiers(spiderLevel(3), 2),
      ...tiers(spiderLevel(4), 3),
    ],
  },
  pyramid: {
    name: "Pyramid",
    goal: "Take the pyramid apart in pairs that add up to 13.",
    help: "Tap two open cards to pair them. Jacks count 11, queens 12, and a king goes on its own.",
    levels: [
      ...tiers(pyramidLevel(Infinity, "No limit on the stock"), 2),
      ...tiers(pyramidLevel(2, "3 times through the stock"), 3),
      ...tiers(pyramidLevel(1, "Twice through the stock"), 3),
      ...tiers(pyramidLevel(0, "Once through the stock"), 2),
    ],
  },
};
