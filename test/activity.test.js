import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createActivityLog, withActivity } from '../src/activity.js';

const pr = { owner: 'octocat', repo: 'demo', number: 3, title: 'Fix bug' };

test('records a successful review with its comment link', async () => {
  const log = createActivityLog();
  const review = withActivity(log, async () => ({ skipped: false, action: 'created', commentUrl: 'https://x/c/1' }));
  await review(pr);
  const [e] = log.list();
  assert.equal(e.status, 'posted');
  assert.equal(e.commentUrl, 'https://x/c/1');
  assert.equal(e.prUrl, 'https://github.com/octocat/demo/pull/3');
  assert.ok(e.finishedAt);
});

test('records failures and still rethrows', async () => {
  const log = createActivityLog();
  const review = withActivity(log, async () => { throw new Error('Gemini request failed: 429'); });
  await assert.rejects(review(pr), /429/);
  assert.equal(log.list()[0].status, 'failed');
  assert.match(log.list()[0].error, /429/);
});

test('keeps only the newest entries, newest first', () => {
  const log = createActivityLog(3);
  for (let n = 1; n <= 5; n++) log.start({ ...pr, number: n });
  assert.deepEqual(log.list().map((e) => e.number), [5, 4, 3]);
});
