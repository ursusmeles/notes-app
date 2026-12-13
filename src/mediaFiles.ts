import { attachmentType, validAttachment, type Attachment } from '../shared/attachments.mjs';
import { encodeDatabaseData, readDatabaseData } from './databaseModel';
import type { Note } from './noteModel';

// An ordinary Markdown link keeps file blocks portable, including when a block
// is cut into a subnote. File bytes stay in the notebook's content-addressed store.
export function fileReference(file: Attachment) {
  const name = encodeURIComponent(file.name).replace(/[()']/g, char => '%' + char.charCodeAt(0).toString(16));
  return `notes://file/${file.id}/${file.size}/${name}`;
}

export function fileFromReference(url: string): Attachment | undefined {
  const match = /^notes:\/\/file\/([a-f0-9]{64})\/(\d{1,8})\/([^/\s()]{1,2200})$/.exec(url);
  if (!match) return;
  try {
    const name = decodeURIComponent(match[3]!);
    const file = { id: match[1], size: Number(match[2]), name, type: attachmentType(name) };
    return validAttachment(file) ? file : undefined;
  } catch { return; }
}

function inlineFiles(markdown: string) {
  const files = new Map<string, Attachment>();
  for (const match of markdown.matchAll(/\]\((notes:\/\/file\/[^)\s]+)\)/g)) {
    const file = fileFromReference(match[1]!);
    if (file) files.set(fileReference(file), file);
  }
  return files;
}

// Upgrade only legacy attachments not yet represented in the body. After a
// successful editor load, NoteEditor persists this migration once via writeNote.
export function markdownWithFiles(markdown: string, files: Attachment[]) {
  if (!files.length) return markdown;
  const existing = inlineFiles(markdown);
  const blocks = files.filter(file => !existing.has(fileReference(file))).map(file =>
    `[${file.name.replace(/[\[\]*_~`]/g, '\\$&')}](${fileReference(file)})`);
  if (!blocks.length) return markdown;
  return [markdown, ...blocks].filter(Boolean).join('\n\n');
}

// Called inside the same write as an editor body change. Undo/redo, removing
// the last file and inserting a copied block must also change the sync manifest.
export function withInlineAttachments(note: Note, previousMarkdown?: string): Note {
  if (note.markdown === previousMarkdown ||
      (!note.markdown.includes('notes://file/') && !note.databaseData?.includes('"files"'))) return note;
  const data = readDatabaseData(note);
  if (data.config?.enabled) return note;
  const files = Array.from(inlineFiles(note.markdown).values());
  if (!files.length && previousMarkdown === undefined) return note;
  if (JSON.stringify(data.files ?? []) === JSON.stringify(files)) return note;
  return { ...note, databaseData: encodeDatabaseData({ ...data, files: files.length ? files : undefined }) };
}
