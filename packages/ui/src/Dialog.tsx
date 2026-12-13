import type { ReactNode } from "react";
import { Dialog as AriaDialog, Heading, Modal, ModalOverlay } from "react-aria-components";

// Modal dialog (staging wizard): focus stays inside, Escape closes unless isBusy.
export function Dialog({ title, isOpen, isBusy, onClose, children }: { title: string; isOpen: boolean; isBusy?: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <ModalOverlay isOpen={isOpen} onOpenChange={(open) => !open && onClose()} isDismissable={!isBusy} isKeyboardDismissDisabled={isBusy} className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/30 px-4 pt-12 pb-4">
      <Modal className="w-full max-w-[560px] rounded-(--radius-md) bg-bg shadow-(--shadow-sidebar)">
        <AriaDialog className="px-6 pt-5 pb-4 outline-none">
          <Heading slot="title" className="m-0 text-(length:--text-lg) font-semibold">
            {title}
          </Heading>
          {children}
        </AriaDialog>
      </Modal>
    </ModalOverlay>
  );
}
