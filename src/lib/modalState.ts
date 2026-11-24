'use client';

import { useEffect, useSyncExternalStore } from 'react';

// Counts open dialogs, so floating UI (like the chat button) can step aside while any dialog is up.
let openCount = 0;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** Call from a dialog component; registers it as open while `open` is true. */
export function useRegisterModal(open: boolean) {
  useEffect(() => {
    if (!open) return;
    openCount += 1;
    emit();
    return () => {
      openCount -= 1;
      emit();
    };
  }, [open]);
}

/** True while at least one dialog is open. */
export function useAnyModalOpen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => openCount > 0,
    () => false
  );
}
