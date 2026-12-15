import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepareDiff, splitDiffByFile } from '../src/diff.js';

const fileDiff = (path, lines = 1) =>
  `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n` + '+x\n'.repeat(lines);

test('splits a diff per file', () => {
  const files = splitDiffByFile(fileDiff('a.js') + fileDiff('src/b.js'));
  assert.deepEqual(files.map((f) => f.path), ['a.js', 'src/b.js']);
});

test('skips lock files and binaries', () => {
  const out = prepareDiff(fileDiff('app.js') + fileDiff('package-lock.json') + fileDiff('logo.png'));
  assert.deepEqual(out.files, ['app.js']);
  assert.deepEqual(out.skipped, ['package-lock.json', 'logo.png']);
  assert.equal(out.truncated, false);
});

test('caps total size but still fits later small files', () => {
  const out = prepareDiff(fileDiff('small1.js') + fileDiff('huge.js', 5000) + fileDiff('small2.js'), 500);
  assert.deepEqual(out.files, ['small1.js', 'small2.js']);
  assert.deepEqual(out.skipped, ['huge.js']);
  assert.equal(out.truncated, true);
});
