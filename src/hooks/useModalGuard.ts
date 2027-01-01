import { useCallback, useEffect, useRef } from "react";
import { trackOpenModal } from "@/lib/client/modal-history";

export const DISCARD_MESSAGE = "內容尚未儲存，確定要關閉並放棄修改？";

type Options = {
  open?: boolean;
  /** Read when the person tries to leave, so it may use refs. */
  isDirty: () => boolean;
  onClose: () => void;
  busy?: boolean;
};

/**
 * Protects a form from accidental dismissal: outside tap, Esc, ✕, the back button and reload.
 * Returns the guarded close, which reports whether the form closed.
 * An explicit 取消 button may still call the plain close.
 */
export function useModalGuard({ open = true, isDirty, onClose, busy = false }: Options) {
  const latest = useRef({ isDirty, onClose, busy });
  useEffect(() => { latest.current = { isDirty, onClose, busy }; });

  const requestClose = useCallback(() => {
    const now = latest.current;
    if (now.busy) return false;
    if (now.isDirty() && !window.confirm(DISCARD_MESSAGE)) return false;
    now.onClose();
    return true;
  }, []);

  useEffect(() => {
    if (!open) return;
    const release = trackOpenModal(requestClose);
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (latest.current.isDirty()) event.preventDefault();
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      release();
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, [open, requestClose]);

  return requestClose;
}
