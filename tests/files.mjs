// Node 専用: sw.js の precache 一覧が app/ の実ファイルと一致するか（NFR-02）、外部URLを含まないか（NFR-03）
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const SKIP = new Set(['tests', 'tools', 'sw.js']);

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const rel = relative(APP, p).replace(/\\/g, '/');
    if (SKIP.has(rel.split('/')[0])) continue;
    if (statSync(p).isDirectory()) out.push(...walk(p)); else out.push(rel);
  }
  return out;
}

export function registerFiles(t) {
  t.test('sw.js の precache 一覧が実ファイルと一致', () => {
    const sw = readFileSync(join(APP, 'sw.js'), 'utf8');
    const list = JSON.parse(sw.match(/const PRECACHE = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"').replace(/,\s*\]/, ']'));
    t.eq([...list].sort(), walk(APP).sort());
  });
  t.test('クエストに割り当てた背景イラストのファイルが全部ある', () => {
    const names = globalThis.__sceneNames || [];
    t.ok(names.length > 0, '割り当て一覧が空');
    for (const n of names) t.ok(walk(APP).includes(`img/${n}.svg`), `img/${n}.svg がない`);
  });
  t.test('外部URL（http/https）を参照していない', () => {
    for (const f of walk(APP).filter((f) => /\.(js|html|css|webmanifest)$/.test(f))) {
      const src = readFileSync(join(APP, f), 'utf8');
      t.notOk(/https?:\/\//.test(src), `${f} に外部URL`);
    }
  });
}
