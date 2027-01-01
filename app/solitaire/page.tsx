import React from "react";
import type { Metadata } from "next";
import SolitaireLoader from "@/components/solitaire/SolitaireLoader";

export const metadata: Metadata = {
  title: "Solitaire | EIGH",
  description:
    "Klondike solitaire where every deal can be won, with draw one or draw three, hints and undo.",
};

const Page = () => (
  <main className="main-container">
    <SolitaireLoader />
  </main>
);

export default Page;
