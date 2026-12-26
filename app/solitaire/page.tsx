import React from "react";
import type { Metadata } from "next";
import SolitaireLoader from "@/components/solitaire/SolitaireLoader";

export const metadata: Metadata = {
  title: "Solitaire | EIGH",
  description: "Klondike solitaire with draw one or draw three, hints, undo and a saved game.",
};

const Page = () => (
  <main className="main-container">
    <SolitaireLoader />
  </main>
);

export default Page;
