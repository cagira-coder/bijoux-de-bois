// Assemble public/i18n/<langue>.json à partir de scripts/traductions/*.txt.
// Chaque ligne est « identifiant|texte » : fr.txt donne la phrase française, les autres fichiers sa traduction.
// Un texte absent reste affiché en français. Usage : node scripts/traduire.js
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, 'traductions');
const out = path.join(__dirname, '..', 'public', 'i18n');
const read = (lang) => new Map(fs.readFileSync(path.join(dir, `${lang}.txt`), 'utf8').split(/\r?\n/)
  .filter(Boolean)
  .map((line) => {
    const i = line.indexOf('|');
    return [line.slice(0, i), line.slice(i + 1).replace(/\\n/g, '\n')];
  }));
const norm = (s) => s.trim().replace(/\s+/g, ' ');

const french = read('fr');
fs.mkdirSync(out, { recursive: true });
for (const lang of ['es', 'ca', 'en', 'de', 'it']) {
  const translated = read(lang);
  const missing = [...french.keys()].filter((k) => !translated.has(k));
  const unknown = [...translated.keys()].filter((k) => !french.has(k));
  const dict = {};
  for (const [key, source] of french) if (translated.has(key)) dict[norm(source)] = translated.get(key);
  fs.writeFileSync(path.join(out, `${lang}.json`), JSON.stringify(dict));
  console.log(lang, Object.keys(dict).length, 'textes', missing.length ? `manquants : ${missing}` : '', unknown.length ? `inconnus : ${unknown}` : '');
}
