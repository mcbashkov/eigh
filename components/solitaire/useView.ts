import { useSyncExternalStore } from "react";
import { GAME_IDS, type GameId, LEVELS } from "@/lib/solitaire/games";
import { levelKey } from "@/components/solitaire/storage";

/**
 * The address says what is on screen, so that Back, reload and bookmarks work: #spider is the menu
 * open at Spider, #spider-3 its third level.
 */
interface View {
  id: GameId | null;
  level: number | null;
}

export const menuHref = (id: GameId) => `#${id}`;
export const levelHref = (id: GameId, level: number) => `#${levelKey(id, level)}`;

function subscribe(onChange: () => void) {
  // A link in the site's header drops the hash without a hashchange event; `navigation` notices.
  const { navigation } = window as Window & { navigation?: EventTarget };
  window.addEventListener("hashchange", onChange);
  window.addEventListener("popstate", onChange);
  navigation?.addEventListener("currententrychange", onChange);

  return () => {
    window.removeEventListener("hashchange", onChange);
    window.removeEventListener("popstate", onChange);
    navigation?.removeEventListener("currententrychange", onChange);
  };
}

/** Browser only. */
export function useView(): View {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  const [name, number] = hash.slice(1).split("-");
  const id = GAME_IDS.find((game) => game === name) ?? null;
  const level = Number(number) - 1;

  return { id, level: id && level in LEVELS ? level : null };
}
