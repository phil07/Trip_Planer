// Baut für Tests ein winziges PMTiles-Archiv (Format v3) mit Orten im Overture-Aufbau
import { gzipSync } from 'node:zlib';

const varint = (n) => {
  const out = [];
  while (n > 127) {
    out.push((n % 128) | 128);
    n = Math.floor(n / 128);
  }
  return [...out, n];
};
const bytes = (field, body) => [...varint(field * 8 + 2), ...varint(body.length), ...body];
const text = (field, s) => bytes(field, [...Buffer.from(s)]);
const zig = (n) => (n < 0 ? -2 * n - 1 : 2 * n);
// places: [{ px, py, props }] – Lage in der Kachel 0…4096
export function mvt(places) {
  const keys = [],
    values = [],
    at = (list, v) => (list.includes(v) ? list.indexOf(v) : list.push(v) - 1);
  const feats = places.map(({ px, py, props }) => {
    const tags = Object.entries(props).flatMap(([k, v]) => [at(keys, k), at(values, v)]);
    return bytes(2, [...bytes(2, tags.flatMap(varint)), 24, 1, ...bytes(4, [9, zig(px), zig(py)].flatMap(varint))]); // prettier-ignore
  });
  const value = (v) => {
    if (typeof v === 'string') return bytes(4, text(1, v));
    const f = Buffer.alloc(8);
    f.writeDoubleLE(v);
    return bytes(4, [25, ...f]);
  };
  return Buffer.from(bytes(3, [...text(1, 'place'), ...feats.flat(), ...keys.flatMap((k) => text(3, k)), ...values.flatMap(value), 40, ...varint(4096), 120, 2])); // prettier-ignore
}
const directory = (list) => {
  let last = 0;
  const ids = list.flatMap((e) => {
    const d = varint(e.id - last);
    last = e.id;
    return d;
  });
  return gzipSync(Buffer.from([...varint(list.length), ...ids, ...list.flatMap((e) => varint(e.run)), ...list.flatMap((e) => varint(e.len)), ...list.flatMap((e) => varint(e.off + 1))])); // prettier-ignore
};
// tiles: [[id, Buffer]] nach id sortiert; das Verzeichnis liegt wie im echten Archiv eine Ebene tiefer
export function pmtiles(tiles) {
  let off = 0;
  const packed = tiles.map(([id, b]) => {
    const data = gzipSync(b),
      e = { id, run: 1, len: data.length, off };
    off += data.length;
    return { e, data };
  });
  const leaf = directory(packed.map((p) => p.e)),
    root = directory([{ id: 0, run: 0, len: leaf.length, off: 0 }]);
  const head = Buffer.alloc(16384);
  head.write('PMTiles');
  head[7] = 3;
  [head[97], head[98], head[99]] = [2, 2, 1];
  root.copy(head, 127);
  const num = (at, v) => head.writeBigUInt64LE(BigInt(v), at);
  num(8, 127);
  num(16, root.length);
  num(40, 16384);
  num(56, 16384 + leaf.length);
  return Buffer.concat([head, leaf, ...packed.map((p) => p.data)]);
}
export const place = (name, hierarchy, o = {}) => ({ '@name': name, taxonomy: JSON.stringify({ hierarchy: hierarchy.split('/') }), confidence: 0.95, addresses: '[{"freeform":"1-2-3","locality":"Testdorf"}]', ...o }); // prettier-ignore
