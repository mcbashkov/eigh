import React from "react";
import type { Metadata } from "next";
import SolitaireLoader from "@/components/solitaire/SolitaireLoader";

export const metadata: Metadata = {
  title: "Solitaire | EIGH",
  description:
    "Klondike, FreeCell, Spider and Pyramid solitaire on ten levels, where every deal can be won.",
};

const Page = () => (
  <main className="main-container">
    <SolitaireLoader />
  </main>
);

export default Page;
