import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { publishAndroidRelease, publishedAndroidRelease } from './androidReleases.mjs';

test('Android releases become visible only once complete and preserve versioned downloads', async () => {
  const root = await mkdtemp(join(tmpdir(), 'notes-android-'));
  const directory = join(root, 'updates');
  const bytes = Buffer.from('APK bytes');
  const payload = (value = bytes) => Readable.from([value]);
  try {
    assert.equal(await publishedAndroidRelease(directory), null);
    const first = await publishAndroidRelease(directory, 14, '0.9.0', payload());
    assert.equal(first.sha256, createHash('sha256').update(bytes).digest('hex'));
    assert.deepEqual(await publishAndroidRelease(directory, 14, '0.9.0', payload()), first);
    await assert.rejects(publishAndroidRelease(directory, 14, '0.9.0', payload('another APK')), /version code/);
    await assert.rejects(publishAndroidRelease(directory, 15, '0.9.1', Readable.from((async function* () {
      yield bytes;
      throw new Error('upload interrupted');
    })())), /upload interrupted/);
    assert.deepEqual(await readdir(directory), ['14']);
    assert.deepEqual((await publishedAndroidRelease(directory)).metadata, first);
    const next = await publishAndroidRelease(directory, 16, '0.9.2', payload('new APK'));
    assert.deepEqual((await publishedAndroidRelease(directory)).metadata, next);
    assert.deepEqual(await readFile((await publishedAndroidRelease(directory, 14)).apk), bytes);
    await assert.rejects(publishAndroidRelease(directory, 15, '0.9.1', payload()), /newer/);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});
