"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useRef, useState, type ReactNode } from "react";
import { useModalGuard } from "@/hooks/useModalGuard";

/** Wrap a ✕ button in this so it asks before discarding unsaved content. */
export const AppModalClose = Dialog.Close;

/** Shared focus trap and scroll boundary; callers retain their save/cancel handlers. */
export function AppModal({ title, onClose, children, wide = true, value, busy = false }: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  /** The form's state. Without it, any input event counts as unsaved content. */
  value?: unknown;
  busy?: boolean;
}) {
  const returnFocus = useRef<HTMLElement | null>(null);
  const content = useRef<HTMLDivElement>(null);
  const touched = useRef(false);
  const current = value === undefined ? undefined : JSON.stringify(value);
  const [opened] = useState(current);
  const requestClose = useModalGuard({
    isDirty: () => current === undefined ? touched.current : current !== opened,
    onClose,
    busy,
  });
  return <Dialog.Root open onOpenChange={open => { if (!open) requestClose(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="family-modal-overlay" />
      <Dialog.Content ref={content} className={`family-dialog family-shell ${wide ? "family-dialog-wide" : ""}`}
        aria-describedby={undefined}
        onInput={() => { touched.current = true; }}
        onOpenAutoFocus={event => {
          returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          // Start at the dialog heading, not an input which would immediately open the phone keyboard.
          event.preventDefault();
          content.current?.focus();
        }}
        onCloseAutoFocus={event => {
          event.preventDefault();
          if (returnFocus.current?.isConnected) returnFocus.current.focus();
        }}>
        <Dialog.Title className="sr-only">{title}</Dialog.Title>
        {children}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
