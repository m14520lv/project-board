import { describe, expect, it } from 'vitest';
import { makeBoard, makeProject, T0 } from '../test/factories';
import { applyChanges, diffBoards, projectCore } from './history';
import { mergeBoards, purgeTombstones, sameBoard } from './merge';
import { addNote, cleanNoteText, deleteNote, liveNotes } from './notes';
import type { Note } from './schema';
import { replaceBoard } from './transfer';

const T1 = '2026-12-03T18:00:00.000Z';
const T2 = '2026-12-04T18:00:00.000Z';
const note = (over: Partial<Note> = {}): Note => ({ id: 'n1', text: 'Copy is approved', source: 'voice', createdAt: T0, updatedAt: T0, ...over });

describe('notes on a card (§5.8)', () => {
  it('adds a cleaned note as a touch, and nothing for empty text or a missing card', () => {
    const b = makeBoard([makeProject({ id: 'p' })]);
    const next = addNote(b, 'p', 'n1', '  Copy is\n approved  ', 'voice', T1);
    expect(next.projects[0]!.notes).toEqual([{ id: 'n1', text: 'Copy is approved', source: 'voice', createdAt: T1, updatedAt: T1 }]);
    expect(next.projects[0]!.lastTouchedAt).toBe(T1);
    expect(addNote(b, 'p', 'n2', '   ', 'manual', T1)).toBe(b);
    expect(addNote(b, 'gone', 'n2', 'Hi', 'manual', T1)).toBe(b);
  });

  it('caps a note at 2000 characters', () => {
    expect(cleanNoteText('a'.repeat(2500))).toHaveLength(2000);
  });

  it('lists live notes newest first, ties by id', () => {
    const p = makeProject({
      notes: [note({ id: 'b', createdAt: T1 }), note({ id: 'a', createdAt: T1 }), note({ id: 'old' }), note({ id: 'dead', createdAt: T2, deletedAt: T2 })],
    });
    expect(liveNotes(p).map((n) => n.id)).toEqual(['a', 'b', 'old']);
  });

  it('removes a note as a tombstone, once', () => {
    const b = makeBoard([makeProject({ id: 'p', notes: [note(), note({ id: 'n2' })] })]);
    const next = deleteNote(b, 'p', 'n1', T1);
    expect(next.projects[0]!.notes[0]).toMatchObject({ deletedAt: T1, updatedAt: T1 });
    expect(next.projects[0]!.notes[1]).toBe(b.projects[0]!.notes[1]);
    expect(next.projects[0]!.lastTouchedAt).toBe(T1);
    expect(deleteNote(next, 'p', 'n1', T2)).toBe(next);
    expect(deleteNote(b, 'p', 'other', T1)).toBe(b);
  });
});

describe('notes in sync, undo, purge, and import', () => {
  it('merges notes by id, newer wins, and a tombstone stays deleted', () => {
    const base = makeProject({ id: 'p', notes: [note()] });
    const phone = makeBoard([{ ...base, notes: [note({ text: 'Edited', updatedAt: T1 }), note({ id: 'n2', updatedAt: T1 })] }]);
    const laptop = makeBoard([{ ...base, notes: [note({ deletedAt: T2, updatedAt: T2 }), note({ id: 'n3' })] }]);
    const merged = mergeBoards(phone, laptop).projects[0]!.notes;
    expect(merged.map((n) => [n.id, n.deletedAt ?? null])).toEqual([
      ['n1', T2],
      ['n2', null],
      ['n3', null],
    ]);
  });

  it('purges old note tombstones and compares notes regardless of order', () => {
    const now = new Date('2027-01-10T12:00:00.000Z');
    const b = makeBoard([makeProject({ id: 'p', notes: [note({ id: 'old', deletedAt: '2026-12-01T00:00:00.000Z' }), note({ id: 'live' })] })]);
    expect(purgeTombstones(b, now).projects[0]!.notes.map((n) => n.id)).toEqual(['live']);
    const flipped = makeBoard([makeProject({ id: 'p', notes: [...b.projects[0]!.notes].reverse() })]);
    expect(sameBoard(b, flipped)).toBe(true);
  });

  it('records a note change as its own undo entry, and undoes and redoes it', () => {
    const b = makeBoard([makeProject({ id: 'p' })]);
    const next = addNote(b, 'p', 'n1', 'Hi', 'voice', T1);
    const changes = diffBoards(b, next);
    expect(changes.map((c) => c.type)).toEqual(['project', 'note']);
    expect(projectCore(next.projects[0]!)).not.toHaveProperty('notes');
    const undone = applyChanges(next, changes, 'undo', T2);
    expect(undone.projects[0]!.notes[0]).toMatchObject({ id: 'n1', deletedAt: T2 });
    const redone = applyChanges(undone, changes, 'redo', T2);
    expect(redone.projects[0]!.notes[0]).toMatchObject({ id: 'n1', text: 'Hi', updatedAt: T2 });
    expect(redone.projects[0]!.notes[0]!.deletedAt).toBeUndefined();
  });

  it('keeps notes when a project change is undone, and starts a re-added project without notes', () => {
    const b = makeBoard([makeProject({ id: 'p', notes: [note()] })]);
    const renamed = { ...b, projects: [{ ...b.projects[0]!, title: 'New', updatedAt: T1 }] };
    const back = applyChanges(renamed, diffBoards(b, renamed), 'undo', T2);
    expect(back.projects[0]!.notes).toEqual([note()]);
    const gone = makeBoard([]);
    expect(applyChanges(gone, diffBoards(b, gone), 'undo', T2).projects[0]!.notes).toEqual([]);
  });

  it('skips an undo for a note on a card that is gone', () => {
    const b = makeBoard([makeProject({ id: 'p' })]);
    const next = addNote(b, 'p', 'n1', 'Hi', 'voice', T1);
    const step = diffBoards(b, next).filter((c) => c.type === 'note');
    const empty = makeBoard([]);
    expect(applyChanges(empty, step, 'undo', T2).projects).toEqual([]);
  });

  it('an import restamps its notes and tombstones the ones it lacks', () => {
    const current = makeBoard([makeProject({ id: 'p', notes: [note({ id: 'mine' })] })]);
    const incoming = makeBoard([makeProject({ id: 'p', notes: [note({ id: 'theirs' })] })]);
    const out = replaceBoard(current, incoming, T2).projects[0]!.notes;
    expect(out.map((n) => [n.id, n.updatedAt, n.deletedAt ?? null])).toEqual([
      ['theirs', T2, null],
      ['mine', T2, T2],
    ]);
    const fresh = replaceBoard(makeBoard([]), incoming, T2).projects[0]!.notes;
    expect(fresh.map((n) => n.id)).toEqual(['theirs']);
  });
});
