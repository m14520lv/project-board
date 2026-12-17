import { mapProject } from './ops';
import { MAX_NOTE_LENGTH, type BoardData, type Note, type NoteSource, type Project } from './schema';

/**
 * A card's notes (§5.8): short plain-text notes, said by voice or typed, shown newest first under the card's items.
 * Adding or removing one is a content edit, so it counts as a touch (§5.2). Removing leaves a tombstone for sync.
 */

/** Spaces and line breaks collapse to one line, and a note never runs past the cap. */
export const cleanNoteText = (text: string): string => text.replace(/\s+/g, ' ').trim().slice(0, MAX_NOTE_LENGTH);

export function liveNotes(project: Pick<Project, 'notes'>): Note[] {
  return project.notes.filter((n) => !n.deletedAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
}

/** Adds a note to the card. Nothing changes when the text is empty or the card is gone. */
export function addNote(board: BoardData, projectId: string, id: string, text: string, source: NoteSource, now: string): BoardData {
  const clean = cleanNoteText(text);
  if (!clean) return board;
  const note: Note = { id, text: clean, source, createdAt: now, updatedAt: now };
  return mapProject(board, projectId, (p) => ({ ...p, notes: [...p.notes, note], lastTouchedAt: now }));
}

export function deleteNote(board: BoardData, projectId: string, id: string, now: string): BoardData {
  return mapProject(board, projectId, (p) => {
    if (!p.notes.some((n) => n.id === id && !n.deletedAt)) return p;
    return { ...p, notes: p.notes.map((n) => (n.id === id ? { ...n, deletedAt: now, updatedAt: now } : n)), lastTouchedAt: now };
  });
}
