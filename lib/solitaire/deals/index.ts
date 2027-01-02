import type { GameId } from "@/lib/solitaire/games";

/** For each level its deals, easiest first: a seed, a space, and the moves that win it. */
export type Deals = string[][];

const LOADERS: Record<GameId, () => Promise<{ default: Deals }>> = {
  klondike: () => import("./klondike.json"),
  freecell: () => import("./freecell.json"),
  spider: () => import("./spider.json"),
  pyramid: () => import("./pyramid.json"),
};

const loaded: Partial<Record<GameId, Promise<Deals>>> = {};

/** Loads the deals of a game once, or again after it failed. */
export const loadDeals = (id: GameId) =>
  (loaded[id] ??= LOADERS[id]().then(
    ({ default: deals }) => deals,
    (error) => {
      delete loaded[id];
      throw error;
    },
  ));

export const readDeal = (deal: string) => {
  const [seed, line] = deal.split(" ");
  return { seed: Number(seed), line };
};
