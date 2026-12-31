import { randomUUID } from 'node:crypto';
import { chmodSync, lstatSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Script } from 'node:vm';

const root = resolve(import.meta.dirname, '..');
const read = file => readFileSync(join(root, file));

// Match manifest entries to actual names, without resolving aliases like ./ or ../.
function collectScripts(directory, files) {
  for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
    const file = directory + '/' + entry.name;
    if (entry.isSymbolicLink()) throw new Error('Unexpected symlink: ' + file);
    if (entry.isDirectory()) collectScripts(file, files);
    else if (entry.isFile() && file.endsWith('.js')) files.add(file);
  }
}

function orderedScripts() {
  if (!lstatSync(join(root, 'web')).isDirectory()) throw new Error('Expected a web/ source directory');
  const files = new Set();
  collectScripts('web', files);
  const order = JSON.parse(read('web/app.order.json').toString('utf8'));
  if (!Array.isArray(order) || !order.length) throw new Error('Expected a nonempty array in web/app.order.json');
  if (new Set(order).size !== order.length) throw new Error('Duplicate path in web/app.order.json');
  for (const file of order) {
    if (!files.delete(file)) throw new Error('Missing or invalid script in web/app.order.json: ' + JSON.stringify(file));
  }
  if (files.size) throw new Error('Scripts missing from web/app.order.json: ' + [...files].join(', '));
  return order;
}

function buildPage() {
  const order = orderedScripts();
  const template = read('web/index.template.html');
  const css = read('web/styles/base.css');
  const js = Buffer.concat(order.map(read));
  // All parts share one classic script scope. Compile without running application code.
  new Script(js.toString('utf8'), { filename: 'inline-app.js' });

  // Splice literal bytes so JS replacement tokens and embedded NULs survive.
  const chunks = [];
  let cursor = 0;
  for (const [marker, source] of [['@@HEAD_CSS@@', css], ['@@CLASSIC_APP@@', js]]) {
    const offset = template.indexOf(marker);
    if (offset < cursor || offset !== template.lastIndexOf(marker)) {
      throw new Error('Missing, repeated or out-of-order marker in web/index.template.html: ' + marker);
    }
    chunks.push(template.subarray(cursor, offset), source);
    cursor = offset + Buffer.byteLength(marker);
  }
  chunks.push(template.subarray(cursor));
  return Buffer.concat(chunks);
}

const page = buildPage();
const output = join(root, 'public', 'index.html');
const temp = join(root, 'public', '.index-' + randomUUID() + '.tmp');
try {
  writeFileSync(temp, page, { flag: 'wx' });
  chmodSync(temp, 0o644); // Docker builds as root and serves the file as node.
  renameSync(temp, output);
} finally {
  rmSync(temp, { force: true });
}
console.log('Built public/index.html (' + page.length + ' bytes)');
