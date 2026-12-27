import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syncQueue } from '../src/syncQueue.ts';

test('overlapping sync callers wait for a fresh snapshot and share one follow-up', async () => {
  const first = Promise.withResolvers();
  let requests = 0;
  const sync = syncQueue(async () => ++requests === 1 ? first.promise : true);
  const old = sync();
  await Promise.resolve();
  const afterEdit = sync();
  assert.equal(sync(), afterEdit);
  assert.notEqual(old, afterEdit);
  assert.equal(requests, 1);
  first.resolve(false);
  assert.equal(await old, false);
  assert.equal(await afterEdit, true);
  assert.equal(requests, 2);
});

test('failed sync does not stall the queue', async () => {
  let requests = 0;
  const sync = syncQueue(async () => {
    if (!requests++) throw new Error('offline');
    return true;
  });
  await assert.rejects(sync(), /offline/);
  assert.equal(await sync(), true);
});
