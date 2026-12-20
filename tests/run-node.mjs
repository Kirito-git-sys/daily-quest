// Node でテストを実行: node tests/run-node.mjs
import { createRunner } from './harness.js';
import { register } from './cases.js';
import { registerFiles } from './files.mjs';

const { t, run } = createRunner();
register(t);
registerFiles(t);
const results = await run();
for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.name}${r.pass ? '' : '  -> ' + r.error}`);
const fails = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - fails}/${results.length} PASS, ${fails} FAIL`);
process.exit(fails ? 1 : 0);
