// Prépare le dossier publié : copie `web/`, écrit le numéro de version et la liste des fichiers à garder hors réseau.
// Usage : node scripts/build-web.mjs <dossier de sortie> [version]
import { cpSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';

const [out = 'dist', version = 'essai'] = process.argv.slice(2);
rmSync(out, { recursive: true, force: true });
cpSync('web', out, { recursive: true });

writeFileSync(join(out, 'js/version.js'), `export const VERSION = '${version}';\n`);

const walk = (dir) => readdirSync(dir).flatMap((n) => {
  const f = join(dir, n);
  return statSync(f).isDirectory() ? walk(f) : [relative(out, f)];
}).sort();
const hash = createHash('sha256');
for (const f of walk(out)) hash.update(f).update(readFileSync(join(out, f)));
const id = hash.digest('hex').slice(0, 12);

// Le code de chaque version a son propre dossier : un navigateur ne peut pas mélanger deux versions.
mkdirSync(join(out, id));
for (const d of ['js', 'css', 'fonts', 'vendor']) renameSync(join(out, d), join(out, id, d));
for (const page of ['index.html', 'spotify.html']) {
  const f = join(out, page), before = readFileSync(f, 'utf8');
  const after = before.replace(/(["'(])(\.\/)?(js|css|fonts)\//g, `$1./${id}/$3/`);
  if (after === before) throw new Error(page + ' : rien à remplacer');
  writeFileSync(f, after);
}

// Les écrans de lancement ne servent qu'à l'iPad, au moment de l'installation.
// Les voix enregistrées sont lourdes et ne changent presque jamais : l'iPad garde seulement celle qu'il utilise.
const files = walk(out).filter((f) => !/^(sw\.js|img\/launch-|voices\/|\.)/.test(f));
const sw = join(out, 'sw.js'), text = readFileSync(sw, 'utf8');
const done = text.replace("const VERSION = 'essai';", `const VERSION = '${id}';`).replace('const FILES = [];', `const FILES = ${JSON.stringify(['./', ...files.filter((f) => f !== 'index.html')])};`);
if (done === text) throw new Error('sw.js : repères introuvables');
writeFileSync(sw, done);
const size = files.reduce((s, f) => s + statSync(join(out, f)).size, 0);
console.log(`${files.length} fichiers, ${(size / 1e6).toFixed(1)} Mo, version ${version} (${id})`);
