// Run with node scripts/serverPerformance.mjs. Measures loopback HTTP round trips
// against a disposable SQLite server, including JSON encoding and decoding.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { withLiveServer } from './live-fixture.mjs';

const warmups = 20, samples = 100;
const hash = note => createHash('sha256').update(JSON.stringify(note)).digest('hex');
const base = { id: 'editor', title: 'Title', markdown: '', icon: null, font: 'sans', parentId: null,
  position: 1, updatedAt: 1, archivedAt: null };
const initial = { ...base, parentId: 'root', markdown: '- [ ] hello world\n'.repeat(500) };
const notes = [{ ...base, id: 'root' }, initial, { ...base, id: 'blog' },
  ...Array.from({ length: 1000 }, (_, i) => ({ ...base, id: 'child' + i, parentId: 'root', markdown: 'text '.repeat(400) }))];
const posts = Array.from({ length: 50 }, (_, i) => ({
  slug: 'article-' + i, language: 'pl', title: 'Article', intro: 'Intro', date: '2026-03-05',
  cover: 'offer', markdown: 'News today '.repeat(450).trim(),
}));
const manifest = {
  version: 1, name: 'Temporary', origin: 'https://example.org',
  pages: [{ id: 'home', title: 'Homepage', path: '/pl/', language: 'pl', fields: [],
    blocks: [{ key: 'hero', type: 'h1', text: 'Homepage', max: 60 }] }],
  blog: { languages: ['pl', 'en'], covers: [{ id: 'offer', label: 'Offer' }], posts },
};

function summary(times) {
  times.sort((a, b) => a - b);
  const middle = (times.length - 1) / 2;
  return {
    medianMs: +((times[Math.floor(middle)] + times[Math.ceil(middle)]) / 2).toFixed(3),
    p95Ms: +times[Math.ceil(times.length * 0.95) - 1].toFixed(3),
  };
}

await withLiveServer(async ({ owner, request, enroll }) => {
  const book = await request(owner, '/api/notebooks', { name: 'Temporary' }, 201);
  const writer = await enroll(book, 'Writer');
  const observer = await enroll(book, 'Observer');
  const sync = (device, revision, changes = []) => request(device.key, '/api/sync-v4', {
    workspace: book.id, clientId: device.clientId, revision, changes,
  });
  const created = await sync(writer, 0, notes.map(note => ({ id: note.id, base: null, note })));
  const snapshot = await sync(observer, -1);
  assert.equal(snapshot.notes.length, notes.length);
  assert.equal(snapshot.revision, created.revision);
  let revision = snapshot.revision;
  let previous = initial;

  async function measure(blogPosts) {
    const writes = [], reads = [];
    for (let i = 0; i < warmups + samples; i++) {
      const markdown = 'x'.repeat(8192 - 4) + String(i).padStart(4, '0');
      const note = { ...previous, markdown, updatedAt: previous.updatedAt + 10 };
      const change = { id: note.id, base: hash(previous), note };
      const start = performance.now();
      const saved = await sync(writer, revision, [change]);
      const written = performance.now();
      const delta = await sync(observer, revision);
      const read = performance.now();
      assert.equal(saved.revision, revision + 1);
      assert.equal(delta.revision, saved.revision);
      assert.deepEqual(saved.acks, [{ id: note.id, hash: hash(note), status: 'saved' }]);
      assert.deepEqual(saved.notes, [note]);
      assert.deepEqual(delta.notes, [note]);
      if (i >= warmups) {
        writes.push(written - start);
        reads.push(read - written);
      }
      revision = saved.revision;
      previous = note;
    }
    console.log(JSON.stringify({ samples, editKiB: 8, unrelatedBlogPosts: blogPosts,
      writer: summary(writes), observer: summary(reads) }));
  }

  await measure(0);
  const status = await request(writer.key, '/api/notes/blog/website', {
    action: 'connectBlog', automatic: true, language: 'en', manifest,
  });
  assert.equal(status.checked, posts.length);
  const connected = await sync(writer, revision);
  const observed = await sync(observer, revision);
  assert.equal(connected.notes.length, posts.length + 1);
  assert.equal(observed.revision, connected.revision);
  revision = connected.revision;
  await measure(posts.length);
});
