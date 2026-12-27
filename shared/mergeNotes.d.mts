import type { Note } from '../src/noteModel';

export const mergeTextLimit: number;
/** Returns null for overlapping edits or inputs too large to compare safely. */
export function mergeText(base: string, local: string, remote: string): string | null;
/** Merge complete versions of one note, preserving the accepted version on retries. */
export function mergeNotes(base: Note, local: Note, remote: Note): Note | null;
