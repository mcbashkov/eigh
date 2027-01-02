import React from "react";
import { Dialog } from "radix-ui";

interface NewDealDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onNextDeal: () => void;
  onRestart: () => void;
}

/** Asks before the game that is under way is given up. */
const NewDealDialog = ({ open, onOpenChange, onNextDeal, onRestart }: NewDealDialogProps) => {
  const choose = (action: () => void) => () => {
    action();
    onOpenChange(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-dark-900/70" />
        <Dialog.Content id="solitaire-dialog">
          <Dialog.Title className="title">New deal</Dialog.Title>
          <Dialog.Description className="description">
            This ends the game you are playing.
          </Dialog.Description>

          <div className="choices">
            <button type="button" onClick={choose(onNextDeal)}>
              <strong>Next deal</strong>
              <span>Other cards, same level</span>
            </button>
            <button type="button" onClick={choose(onRestart)}>
              <strong>Restart</strong>
              <span>These cards from the start</span>
            </button>
          </div>

          <div className="footer">
            <Dialog.Close>Keep playing</Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};

export default NewDealDialog;
