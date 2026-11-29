import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IMAGE_LIMITS, detectImage, imageProblem, imageSize } from '../src/images';

const png = (w: number, h: number): Buffer => {
  const b = Buffer.alloc(64);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b;
};
const gif = (w: number, h: number): Buffer => {
  const b = Buffer.alloc(32);
  b.write('GIF89a', 0, 'latin1');
  b.writeUInt16LE(w, 6);
  b.writeUInt16LE(h, 8);
  return b;
};
const jpeg = (w: number, h: number, sof = 0xc0): Buffer => {
  // SOI, an APP0 segment of 16 bytes, then the start of frame
  const b = Buffer.alloc(64);
  b.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10], 0);
  const at = 2 + 2 + 0x10;
  b.set([0xff, sof, 0x00, 0x11, 0x08], at);
  b.writeUInt16BE(h, at + 5);
  b.writeUInt16BE(w, at + 7);
  return b;
};
const webpX = (w: number, h: number): Buffer => {
  const b = Buffer.alloc(40);
  b.write('RIFF', 0, 'latin1');
  b.write('WEBP', 8, 'latin1');
  b.write('VP8X', 12, 'latin1');
  b.writeUIntLE(w - 1, 24, 3);
  b.writeUIntLE(h - 1, 27, 3);
  return b;
};
const webpL = (w: number, h: number): Buffer => {
  const b = Buffer.alloc(40);
  b.write('RIFF', 0, 'latin1');
  b.write('WEBP', 8, 'latin1');
  b.write('VP8L', 12, 'latin1');
  b[20] = 0x2f;
  b.writeUInt32LE(((h - 1) << 14) | (w - 1), 21);
  return b;
};
const webpLossy = (w: number, h: number): Buffer => {
  const b = Buffer.alloc(40);
  b.write('RIFF', 0, 'latin1');
  b.write('WEBP', 8, 'latin1');
  b.write('VP8 ', 12, 'latin1');
  b.writeUInt16LE(w, 26);
  b.writeUInt16LE(h, 28);
  return b;
};

test('imageSize reads the dimensions from the header of every format', () => {
  assert.deepEqual(imageSize(png(1448, 1086), 'png'), { width: 1448, height: 1086 });
  assert.deepEqual(imageSize(gif(300, 200), 'gif'), { width: 300, height: 200 });
  assert.deepEqual(imageSize(jpeg(4000, 3000), 'jpg'), { width: 4000, height: 3000 });
  assert.deepEqual(imageSize(jpeg(800, 600, 0xc2), 'jpg'), { width: 800, height: 600 }, 'a progressive jpeg');
  assert.deepEqual(imageSize(webpX(1448, 1086), 'webp'), { width: 1448, height: 1086 });
  assert.deepEqual(imageSize(webpL(640, 480), 'webp'), { width: 640, height: 480 });
  assert.deepEqual(imageSize(webpLossy(512, 256), 'webp'), { width: 512, height: 256 });
  assert.equal(imageSize(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(8)]), 'jpg'), null, 'a truncated jpeg: no size');
});

test('imageProblem refuses a decompression bomb and an unreadable header, and accepts a normal map', () => {
  const check = (buf: Buffer) => {
    const img = detectImage(buf);
    assert.ok(img, 'detected');
    return imageProblem(buf, img!);
  };
  assert.equal(check(png(1448, 1086)), null);
  assert.equal(check(webpX(8000, 6000)), null, '48 megapixels is allowed');
  assert.match(check(png(30000, 30000))!, /túl nagy \(30000×30000/, 'a few KB that unpack to 900 megapixels');
  assert.match(check(jpeg(13000, 100))!, /túl nagy/, 'one side beyond the limit');
  assert.match(check(webpL(10000, 6000))!, /túl nagy/, 'too many pixels (60 MP)');
  assert.match(check(gif(0, 0))!, /nem olvasható/, 'a zero size is a broken file');
  assert.match(check(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(8)]))!, /nem olvasható/);
  assert.equal(IMAGE_LIMITS.pixels, 50_000_000);
});
