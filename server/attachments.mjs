import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { attachmentId, attachmentLimit } from '../shared/attachments.mjs';
import { RequestError } from './store.mjs';

export async function receiveAttachment(directory, id, body) {
  if (!attachmentId.test(id)) throw new RequestError(400, 'Invalid attachment ID');
  const hash = createHash('sha256');
  let size = 0;
  const chunks = [];
  for await (const chunk of body) {
    size += chunk.length;
    if (size > attachmentLimit) throw new RequestError(413, 'Attachment exceeds size limit');
    hash.update(chunk);
    chunks.push(chunk);
  }
  if (!size || hash.digest('hex') !== id) throw new RequestError(400, 'Invalid attachment contents');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = join(directory, '.' + randomUUID());
  try {
    await writeFile(temporary, Buffer.concat(chunks, size), { flag: 'wx', mode: 0o600 });
    await rename(temporary, join(directory, id));
  } finally { await rm(temporary, { force: true }); }
}

export function sendAttachment(directory, id, response) {
  if (!attachmentId.test(id)) return false;
  const path = join(directory, id);
  const file = statSync(path, { throwIfNoEntry: false });
  if (!file?.isFile()) return false;
  response.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Content-Disposition': 'attachment',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Content-Length': file.size,
  });
  createReadStream(path).on('error', () => response.destroy()).pipe(response);
  return true;
}

export function storeArchivedAttachments(directory, files = []) {
  if (!files.length) return;
  const entries = files.map(({ id, data }) => {
    const bytes = Buffer.from(data, 'base64');
    if (!attachmentId.test(id) || createHash('sha256').update(bytes).digest('hex') !== id) {
      throw new RequestError(400, 'Invalid notebook attachment');
    }
    return { id, bytes };
  });
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  for (const { id, bytes } of entries) {
    const temporary = join(directory, '.' + randomUUID());
    try {
      writeFileSync(temporary, bytes, { flag: 'wx', mode: 0o600 });
      renameSync(temporary, join(directory, id));
    } finally { rmSync(temporary, { force: true }); }
  }
}
