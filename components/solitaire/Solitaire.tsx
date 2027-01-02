"use client";

import React from "react";
import GameView from "@/components/solitaire/GameView";
import Menu from "@/components/solitaire/Menu";
import { levelKey, readLast } from "@/components/solitaire/storage";
import { useView } from "@/components/solitaire/useView";
import { GAMES } from "@/lib/solitaire/games";

const Solitaire = () => {
  const { id, level } = useView();
  const columns = id ? GAMES[id].levels[level ?? 0].rules.columns : undefined;

  return (
    <div id="solitaire" style={{ "--columns": columns } as React.CSSProperties}>
      {id && level !== null ? (
        <GameView key={levelKey(id, level)} id={id} level={level} />
      ) : (
        <Menu id={id ?? readLast() ?? "klondike"} />
      )}
    </div>
  );
};

export default Solitaire;
