import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detectImage, isSafeImageName, pruneUploads, uploadsDir } from '../src/images';

const pad = (head: number[] | string, total = 32) =>
  Buffer.concat([Buffer.isBuffer(head) ? head : typeof head === 'string' ? Buffer.from(head, 'latin1') : Buffer.from(head), Buffer.alloc(total)]);

test('detectImage recognizes png/jpeg/gif/webp by magic bytes', () => {
  assert.equal(detectImage(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))?.ext, 'png');
  assert.equal(detectImage(pad([0xff, 0xd8, 0xff, 0xe0]))?.mime, 'image/jpeg');
  assert.equal(detectImage(pad('GIF89a'))?.ext, 'gif');
  assert.equal(detectImage(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(8)]))?.ext, 'webp');
});

test('detectImage rejects scripts, svg, html, short or empty data regardless of the claimed type', () => {
  assert.equal(detectImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')), null);
  assert.equal(detectImage(Buffer.from('<!doctype html><script>alert(1)</script>')), null);
  assert.equal(detectImage(Buffer.from('RIFF....WAVEdata....')), null); // RIFF but not WebP
  assert.equal(detectImage(Buffer.alloc(0)), null);
  assert.equal(detectImage(Buffer.from([0x89, 0x50])), null);
});

test('isSafeImageName only accepts server-generated names (no path tricks)', () => {
  assert.ok(isSafeImageName('0123456789abcdef.png'));
  for (const bad of ['../etc/passwd', '0123456789abcdef.svg', 'abc.png', '0123456789abcdef.png/../x', '', '0123456789ABCDEF.png'])
    assert.equal(isSafeImageName(bad), false, bad);
});

test('uploadsDir validates the room code; pruneUploads removes only unreferenced files', () => {
  const data = mkdtempSync(path.join(os.tmpdir(), 'rpg-img-'));
  try {
    assert.throws(() => uploadsDir(data, '../evil'), /room code/);
    const dir = uploadsDir(data, 'ABCD23');
    writeFileSync(path.join(dir, 'keep.png'), 'x');
    writeFileSync(path.join(dir, 'drop.png'), 'x');
    assert.deepEqual(pruneUploads(dir, new Set(['keep.png'])), ['drop.png']);
    assert.deepEqual(readdirSync(dir), ['keep.png']);
    assert.deepEqual(pruneUploads(path.join(data, 'nope'), new Set()), []);
  } finally {
    rmSync(data, { recursive: true, force: true });
    assert.equal(existsSync(data), false);
  }
});
