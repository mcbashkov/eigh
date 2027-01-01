import React from "react";
import { Dialog } from "radix-ui";
import type { DrawCount } from "@/lib/solitaire";

interface NewGameDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A game is under way, so choosing here gives it up. */
  inProgress: boolean;
  onNewGame: (draw: DrawCount) => void;
  onRestart: () => void;
}

const NewGameDialog = ({
  open,
  onOpenChange,
  inProgress,
  onNewGame,
  onRestart,
}: NewGameDialogProps) => (
  <Dialog.Root open={open} onOpenChange={onOpenChange}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 bg-dark-900/70" />
      <Dialog.Content id="solitaire-dialog">
        <Dialog.Title className="title">New game</Dialog.Title>
        <Dialog.Description className="description">
          {inProgress
            ? "This ends the game you are playing. The next deal can be won too. How many cards should the stock turn over?"
            : "Every deal can be won. How many cards should the stock turn over at a time?"}
        </Dialog.Description>

        <div className="choices">
          <button type="button" onClick={() => onNewGame(1)}>
            <strong>Draw one</strong>
            <span>Every card can be reached</span>
          </button>
          <button type="button" onClick={() => onNewGame(3)}>
            <strong>Draw three</strong>
            <span>Harder: only the top one plays</span>
          </button>
        </div>

        <div className="footer">
          {inProgress && (
            <button type="button" onClick={onRestart}>
              Restart this deal
            </button>
          )}
          <Dialog.Close>{inProgress ? "Keep playing" : "Cancel"}</Dialog.Close>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
);

export default NewGameDialog;
