import type { Note } from '../src/noteModel';

export function validView(value: unknown): value is import('../src/databaseModel').View;
export type ArchivedAttachment = { id: string; data: string };
export type NotebookArchive = { format: 'notes-notebook'; version: 1; name: string; notes: Note[]; attachments?: ArchivedAttachment[] };
export const notebookArchiveLimit: number;
export function readNotebookArchive(value: unknown): NotebookArchive;
export function makeNotebookArchive(name: string, notes: Note[], attachments?: ArchivedAttachment[]): NotebookArchive;
