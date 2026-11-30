// Manual smoke test of the pack routes against a running server: node server/test/packs-http.mjs <port> <dataDir>
// (the data folder's roles.json must grant worldEditor to "packer"). Not part of npm test.
import { strToU8, zipSync } from 'fflate';

const [port, dataDir] = process.argv.slice(2);
const base = `http://127.0.0.1:${port}`;
const png = Buffer.alloc(40);
Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png, 0);
png.writeUInt32BE(13, 8);
png.write('IHDR', 12, 'latin1');
png.writeUInt32BE(64, 16);
png.writeUInt32BE(48, 20);
const j = (v) => strToU8(JSON.stringify(v));
const world = zipSync({
  'pack.json': j({ format: 1, kind: 'world', id: 'httpland', name: 'HTTP-föld' }),
  'atlas.json': j({ maps: [{ key: 'a', name: 'A', image: 'a.png', pins: [] }] }),
  'images/a.png': new Uint8Array(png),
});
const lex = zipSync({
  'pack.json': j({ format: 1, kind: 'lexicon', id: 'httpbook', name: 'HTTP-könyv', source: 'HTB' }),
  'catalog.json': j({ monsters: [{ name: 'Http Goblin', hp: 7, ac: 13 }] }),
});

const call = async (method, path, token, body) => {
  const r = await fetch(base + path, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/octet-stream' } : {}) }, body });
  const ct = r.headers.get('content-type') ?? '';
  return { status: r.status, body: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
};
const must = (cond, msg) => {
  if (!cond) throw new Error('FAIL: ' + msg);
  console.log('ok  ', msg);
};

const reg = await fetch(`${base}/api/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'packer', password: 'Packer1234x' }) });
const login = reg.ok ? await reg.json() : await (await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'packer', password: 'Packer1234x' }) })).json();
const token = login.token;
const other = (await (await fetch(`${base}/api/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'nobody1', password: 'Nobody1234x' }) })).json()).token;

must((await call('GET', '/api/packs', null)).status === 401, 'anonymous: 401');
must((await call('GET', '/api/packs', other)).status === 403, 'not an editor: 403');
must((await call('POST', '/api/packs', other, Buffer.from(world))).status === 403, 'not an editor cannot install: 403');
must((await call('POST', '/api/packs', token, Buffer.from('nem zip, csak szöveg, elég hosszú hogy ne a hossz miatt bukjon el'))).status === 400, 'garbage: 400');
const w = await call('POST', '/api/packs', token, Buffer.from(world));
must(w.status === 200 && w.body.id === 'httpland' && w.body.counts.maps === 1, 'world pack installs');
const mods = await call('GET', '/api/modules', token);
must(mods.body.some((m) => m.kind === 'world' && m.id === 'httpland'), 'the world is in /api/modules');
must((await call('POST', '/api/packs', token, Buffer.from(world))).status === 409, 'installing again: 409');
const atlas = await call('GET', '/api/atlas?world=httpland', token);
must(atlas.status === 200 && atlas.body.maps.length === 1 && /^[a-f0-9]{16}\.png$/.test(atlas.body.maps[0].image), 'its atlas is served, the picture has a server-made name');
const l = await call('POST', '/api/packs', token, Buffer.from(lex));
must(l.status === 200 && l.body.counts.monsters === 1, 'lexicon pack installs');
const lexicons = await call('GET', '/api/lexicons', token);
must(lexicons.body.some((x) => x.id === 'httpbook' && x.counts.monsters === 1), 'the lexicon shows its entry');
const exp = await call('GET', '/api/packs/world/httpland/export', token);
must(exp.status === 200 && exp.body[0] === 0x50 && exp.body[1] === 0x4b, 'the world exports as a zip');
const list = await call('GET', '/api/packs', token);
must(list.body.packs.length === 2, 'both packs are listed');
must((await call('DELETE', '/api/packs/world/azeroth', token)).status === 404, 'a repository module cannot be removed');
must((await call('DELETE', '/api/packs/world/httpland', token)).status === 200, 'the world pack is removed');
must((await call('DELETE', '/api/packs/lexicon/httpbook', token)).status === 200, 'the lexicon pack is removed');
must((await call('GET', '/api/atlas?world=httpland', token)).status === 404, 'the removed world is gone');
console.log('all good', dataDir);
