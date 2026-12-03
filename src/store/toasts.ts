import { create } from 'zustand';

export interface Toast {
  id: number;
  message: string;
  action?: { label: string; run: () => void } | undefined;
}

interface ToastState {
  toasts: Toast[];
  show: (message: string, action?: Toast['action']) => number;
  dismiss: (id: number) => void;
}

/** At most this many toasts stack; older ones give way. */
const MAX_TOASTS = 3;
let nextId = 1;

export const useToasts = create<ToastState>((set) => ({
  toasts: [],
  show: (message, action) => {
    const id = nextId++;
    set((s) => ({ toasts: [...s.toasts, { id, message, action }].slice(-MAX_TOASTS) }));
    return id;
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
