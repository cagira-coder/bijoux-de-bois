// Récupère des produits de l'ancien site « Perle de Rocaille » dans le catalogue,
// catégorie « À trier », masqués (hidden: true) : rien n'est visible en boutique.
//
// Usage : node scripts/import-perle.js "D:\PERLE DE ROCAILLE 3" [--filtre=bois] [--tous] [--ecrire]
//   --filtre=mot  ne garde que les fiches dont le nom/texte contient ce mot (défaut : bois)
//   --en-stock    garde toutes les fiches dont le stock est supérieur à 0
//   --tous        garde toutes les fiches (sans filtre)
//   --ecrire      écrit vraiment (sinon simple simulation)
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const args = process.argv.slice(2);
const SRC = args.find((a) => !a.startsWith('--'));
if (!SRC) { console.error('Indiquez le dossier source.'); process.exit(1); }
const flag = (name) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const IN_STOCK = args.includes('--en-stock');
const FILTER = args.includes('--tous') || IN_STOCK ? null : (flag('filtre') || 'bois').toLowerCase();
const WRITE = args.includes('--ecrire');
const CATEGORY = 'À trier';

const ROOT = path.join(__dirname, '..');
const PRODUCTS_FILE = path.join(ROOT, 'data', 'products.json');
const CATEGORIES_FILE = path.join(ROOT, 'data', 'categories.json');
const IMAGES_DIR = path.join(ROOT, 'public', 'images', 'products');

const decode = (buf) => buf.toString('latin1').replace(/&nbsp;/g, ' ').replace(/&eacute;/g, 'é').replace(/&egrave;/g, 'è').replace(/&amp;/g, '&');
const clean = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const slug = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function parse(file) {
  const html = decode(fs.readFileSync(file));
  const name = clean((html.match(/size="5" color="#CC0066">([\s\S]*?)<\/font>/) || [])[1] || '');
  const desc = clean((html.match(/<p align="justify"[^>]*>[\s\S]*?<font[^>]*>([\s\S]*?)<\/font>/) || [])[1] || '');
  const price = Number((html.match(/name="amount" value="([\d.]+)"/) || [])[1]);
  const ref = (html.match(/name="item_number" value="([^"]+)"/) || [])[1] || '';
  const stock = Number((html.match(/Stock\s*:\s*(\d+)/) || [])[1] || 0);
  const imgs = [...html.matchAll(/<img[^>]+src="([^"]+\.jpe?g)"/gi)].map((m) => m[1]).filter((s) => !/^https?:/.test(s) && !s.startsWith('..'));
  return { name, desc, price, ref, stock, imgs: [...new Set(imgs)] };
}

(async () => {
  const products = JSON.parse(fs.readFileSync(PRODUCTS_FILE, 'utf8'));
  const known = new Set(products.map((p) => p.id));
  const refs = new Set(products.map((p) => p.ref).filter(Boolean));
  const dirs = fs.readdirSync(SRC, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('_'));
  const added = [];

  for (const d of dirs) {
    const dir = path.join(SRC, d.name);
    for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.php'))) {
      const p = parse(path.join(dir, f));
      if (!p.name || !Number.isFinite(p.price) || !p.imgs.length) continue;
      if (IN_STOCK && p.stock < 1) continue;
      if (FILTER && !`${p.name} ${p.desc} ${f}`.toLowerCase().includes(FILTER)) continue;
      if (refs.has(p.ref)) continue;
      let id = slug(`${p.name}-${p.ref}`) || slug(f);
      while (known.has(id)) id += '-2';
      known.add(id);
      const images = [];
      for (const [i, img] of p.imgs.slice(0, 4).entries()) {
        const from = path.join(dir, img);
        if (!fs.existsSync(from)) continue;
        const out = `${id}-${i + 1}.jpg`;
        if (WRITE) await sharp(from).rotate().resize(1200, 1200, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toFile(path.join(IMAGES_DIR, out));
        images.push(`/images/products/${out}`);
      }
      if (!images.length) continue;
      added.push({ id, name: p.name, category: CATEGORY, price: p.price, shortDescription: p.desc.slice(0, 120), description: p.desc, images, stock: p.stock, hidden: true, ref: p.ref, source: `${d.name}/${f}` });
    }
  }

  console.log(`${added.length} produit(s) trouvé(s)${WRITE ? ' — écriture' : ' (simulation, ajoutez --ecrire)'}`);
  added.slice(0, 10).forEach((a) => console.log(` - ${a.name} | ${a.price} € | stock ${a.stock} | ${a.images.length} photo(s) | ${a.source}`));
  if (!WRITE || !added.length) return;

  fs.writeFileSync(PRODUCTS_FILE, JSON.stringify([...products, ...added], null, 2));
  let cats = [];
  try { cats = JSON.parse(fs.readFileSync(CATEGORIES_FILE, 'utf8')); } catch { /* fichier absent */ }
  if (!cats.includes(CATEGORY)) fs.writeFileSync(CATEGORIES_FILE, JSON.stringify([...cats, CATEGORY], null, 2));
})();
