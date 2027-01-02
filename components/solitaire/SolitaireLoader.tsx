"use client";

import dynamic from "next/dynamic";

/** Saved games and records live in localStorage, so all of it renders in the browser. */
const SolitaireLoader = dynamic(() => import("@/components/solitaire/Solitaire"), {
  ssr: false,
  loading: () => (
    <div id="solitaire" aria-busy="true" aria-label="Loading solitaire">
      <div className="felt animate-pulse" />
    </div>
  ),
});

export default SolitaireLoader;
