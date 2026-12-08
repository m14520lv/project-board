import { create } from 'zustand';

export interface Toast {
  id: number;
  message: string;
  action?: { label: string; run: () => void } | undefined;
  /** Bumped by `update`, which restarts the toast's timer. */
  version: number;
  /** How long it stays, in ms. Defaults to TOAST_MS. */
  duration?: number | undefined;
}

interface ToastState {
  toasts: Toast[];
  show: (message: string, action?: Toast['action'], duration?: number) => number;
  /** Changes a visible toast in place and restarts its timer. Returns false when it's already gone. */
  update: (id: number, message: string, action?: Toast['action'], duration?: number) => boolean;
  dismiss: (id: number) => void;
}

/** At most this many toasts stack; older ones give way. */
const MAX_TOASTS = 3;
let nextId = 1;

export const useToasts = create<ToastState>((set, get) => ({
  toasts: [],
  show: (message, action, duration) => {
    const id = nextId++;
    set((s) => ({ toasts: [...s.toasts, { id, message, action, version: 0, duration }].slice(-MAX_TOASTS) }));
    return id;
  },
  update: (id, message, action, duration) => {
    if (!get().toasts.some((t) => t.id === id)) return false;
    set((s) => ({ toasts: s.toasts.map((t) => (t.id === id ? { ...t, message, action, duration, version: t.version + 1 } : t)) }));
    return true;
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
