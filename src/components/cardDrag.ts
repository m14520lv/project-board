import { createContext, type KeyboardEvent, type PointerEvent } from 'react';

/** The grip ⋮⋮ on each card talks to the board's reorder controller through this (§9). */
export interface CardDrag {
  pointerDown: (id: string, e: PointerEvent<HTMLElement>) => void;
  keyDown: (id: string, e: KeyboardEvent<HTMLElement>) => void;
  cancel: () => void;
}

export const CardDragContext = createContext<CardDrag | null>(null);
