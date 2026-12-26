"use client";

import dynamic from "next/dynamic";

/** The deal is random and a saved game lives in localStorage, so the table renders in the browser. */
const SolitaireLoader = dynamic(() => import("@/components/solitaire/Solitaire"), {
  ssr: false,
  loading: () => (
    <div id="solitaire" aria-busy="true" aria-label="Loading solitaire">
      <div className="toolbar">
        <h1>Solitaire</h1>
      </div>
      <div className="felt animate-pulse" />
    </div>
  ),
});

export default SolitaireLoader;
