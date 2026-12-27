/* Espace d'administration : connexion, produits, photos, commandes. */
(() => {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const view = $('#view');
  const nav = $('#admin-nav');
  const money = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
  const dateFmt = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });

  let status = { configured: false, authenticated: false, paymentsEnabled: false };
  let products = [];

  // ---------- Utilitaires ----------

  // Applique le point de cadrage d'une photo (en %) ; sans point, le centre.
  const setFocus = (img, f) => {
    img.style.objectPosition = f ? `${f.x}% ${f.y}%` : '';
    img.style.objectFit = f && f.full ? 'contain' : '';
  };

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
    ));
  }

  let toastTimer;
  function toast(message, isError = false) {
    const el = $('#toast');
    el.textContent = message;
    el.style.background = isError ? 'var(--danger)' : '';
    el.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-visible'), 3200);
  }

  async function api(path, options = {}) {
    const res = await fetch(`/api/admin${path}`, {
      headers: options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' },
      ...options,
      body: options.body instanceof FormData ? options.body : options.body ? JSON.stringify(options.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && path !== '/login' && path !== '/password') {
      status.authenticated = false;
      render();
      throw new Error('Session expirée, reconnectez-vous.');
    }
    if (!res.ok) throw new Error(data.error || 'Une erreur est survenue.');
    return data;
  }

  function stockTag(stock) {
    if (stock === 0) return '<span class="tag tag--out">Épuisé</span>';
    if (stock <= 3) return `<span class="tag tag--low">Stock : ${stock}</span>`;
    return `<span class="tag tag--ok">Stock : ${stock}</span>`;
  }

  // ---------- Connexion ----------

  function renderAuth() {
    nav.hidden = true;
    const setup = !status.configured;
    view.innerHTML = `
      <form class="auth" id="auth-form">
        <h1>${setup ? 'Bienvenue !' : 'Connexion'}</h1>
        <p>${setup
          ? 'Choisissez le mot de passe qui protégera l\'administration de votre boutique (8 caractères minimum).'
          : 'Entrez votre mot de passe administrateur.'}</p>
        <div class="form">
          <input class="sr-only" type="text" name="username" value="admin" autocomplete="username" tabindex="-1" aria-hidden="true" readonly>
          <div class="field">
            <label for="pw">Mot de passe</label>
            <input id="pw" type="password" autocomplete="${setup ? 'new-password' : 'current-password'}" required minlength="8" autofocus>
          </div>
          ${setup ? `
          <div class="field">
            <label for="pw2">Confirmez le mot de passe</label>
            <input id="pw2" type="password" autocomplete="new-password" required minlength="8">
          </div>` : ''}
          <button class="btn btn--primary btn--lg" type="submit">${setup ? 'Créer mon mot de passe' : 'Se connecter'}</button>
        </div>
      </form>`;

    $('#auth-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const password = $('#pw').value;
      if (setup && password !== $('#pw2').value) return toast('Les deux mots de passe ne correspondent pas.', true);
      try {
        await api(setup ? '/setup' : '/login', { method: 'POST', body: { password } });
        status.configured = true;
        status.authenticated = true;
        toast(setup ? 'Mot de passe enregistré. Bienvenue !' : 'Connecté.');
        location.hash = '#produits';
        render();
      } catch (err) {
        toast(err.message, true);
      }
    });
  }

  // ---------- Produits : liste ----------

  const listState = { q: '', cat: '', sort: '', offline: false, selected: new Set() };

  async function renderProducts() {
    view.innerHTML = '<p class="muted">Chargement…</p>';
    try {
      products = await api('/products');
    } catch (err) {
      view.innerHTML = `<p class="empty">${escapeHtml(err.message)}</p>`;
      return;
    }
    const known = new Set(products.map((p) => p.id));
    for (const id of [...listState.selected]) if (!known.has(id)) listState.selected.delete(id);

    const cats = [...new Set(products.map((p) => p.category))];
    // Mots les plus fréquents en début de nom (Bracelet, Sautoir, Collier…) : sélection rapide par type.
    const counts = new Map();
    for (const p of products) {
      const w = p.name.trim().split(/\s+/)[0]?.toLowerCase();
      if (w && w.length > 2) counts.set(w, (counts.get(w) || 0) + 1);
    }
    const words = [...counts].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([w]) => w);

    view.innerHTML = `
      <div class="admin-head">
        <div>
          <h1>Produits</h1>
          <p id="count"></p>
        </div>
        <a class="btn btn--primary" href="#produit/nouveau">+ Ajouter un produit</a>
      </div>
      <div class="ptools">
        <input id="f-search" type="search" placeholder="Rechercher (bracelet, sautoir, bague…)" value="${escapeHtml(listState.q)}">
        <select id="f-cat"><option value="">Toutes les catégories</option>${cats.map((c) => `<option ${c === listState.cat ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}</select>
        <select id="f-sort" aria-label="Trier">${[['', 'Ordre de la boutique'], ['titre', 'Titre A → Z'], ['titre-desc', 'Titre Z → A'], ['prix', 'Prix croissant'], ['prix-desc', 'Prix décroissant']].map(([v, l]) => `<option value="${v}" ${v === listState.sort ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <label class="ptools__check"><input id="f-offline" type="checkbox" ${listState.offline ? 'checked' : ''}> Hors ligne seulement</label>
        <div class="chips">${words.map((w) => `<button type="button" class="chip" data-word="${escapeHtml(w)}">${escapeHtml(w)}</button>`).join('')}</div>
      </div>
      <div class="bulk" id="bulk">
        <label><input id="sel-all" type="checkbox"> Tout sélectionner</label>
        <strong id="sel-count"></strong>
        <span class="bulk__actions" id="bulk-actions" hidden>
          <input id="bulk-cat" list="bulk-cats" placeholder="Nouvelle catégorie" maxlength="40">
          <datalist id="bulk-cats">${cats.map((c) => `<option value="${escapeHtml(c)}">`).join('')}</datalist>
          <button type="button" class="btn btn--ghost btn--sm" data-bulk="category">Changer la catégorie</button>
          <button type="button" class="btn btn--ghost btn--sm" data-bulk="show">Mettre en ligne</button>
          <button type="button" class="btn btn--ghost btn--sm" data-bulk="hide">Masquer</button>
          <button type="button" class="btn btn--danger btn--sm" data-bulk="delete">Supprimer</button>
        </span>
      </div>
      <div class="plist" id="plist"></div>`;

    const visible = () => {
      const q = listState.q.trim().toLowerCase();
      const sorters = {
        titre: (a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base', numeric: true }),
        prix: (a, b) => a.price - b.price,
      };
      const key = listState.sort.replace('-desc', '');
      const sorted = sorters[key] ? [...products].sort(listState.sort.endsWith('-desc') ? (a, b) => sorters[key](b, a) : sorters[key]) : products;
      return sorted.filter((p) => (!q || `${p.name} ${p.category} ${p.shortDescription || ''}`.toLowerCase().includes(q))
        && (!listState.cat || p.category === listState.cat)
        && (!listState.offline || p.hidden));
    };

    function drawRows() {
      const list = visible();
      $('#count').textContent = `${list.length} sur ${products.length} article${products.length > 1 ? 's' : ''}.${listState.sort ? " Choisissez « Ordre de la boutique » pour déplacer les articles." : " Les flèches changent l'ordre d'affichage."}`;
      // Les flèches suivent la liste affichée (catégorie, recherche…), pas un tri par titre ou prix.
      const arrows = !listState.sort;
      $('#plist').innerHTML = list.length ? list.slice(0, 300).map((p, i) => `
          <div class="prow" data-id="${escapeHtml(p.id)}">
            <label class="prow__sel"><input type="checkbox" data-sel ${listState.selected.has(p.id) ? 'checked' : ''} aria-label="Sélectionner"></label>
            <a class="prow__img" href="#produit/${escapeHtml(p.id)}"><img src="${escapeHtml(p.images[0] || '')}" alt="" loading="lazy"></a>
            <div>
              <h3 class="prow__name"><a href="#produit/${escapeHtml(p.id)}">${escapeHtml(p.name)}</a></h3>
              <p class="prow__meta">
                <span>${escapeHtml(p.category)}</span>
                ${p.hidden ? '<span><strong>Hors ligne</strong></span>' : ''}
                <span><strong>${money.format(p.price)}</strong></span>
                ${stockTag(p.stock)}
                <span>${p.images.length} photo${p.images.length > 1 ? 's' : ''}</span>
              </p>
            </div>
            <div class="prow__actions">
              ${arrows ? `<button type="button" class="btn btn--ghost btn--sm" data-move="-1" ${i === 0 ? 'disabled' : ''} aria-label="Monter">↑</button>
              <button type="button" class="btn btn--ghost btn--sm" data-move="1" ${i === list.length - 1 ? 'disabled' : ''} aria-label="Descendre">↓</button>` : ''}
              <a class="btn btn--ghost btn--sm" href="#produit/${escapeHtml(p.id)}">Modifier</a>
              <button type="button" class="btn btn--danger btn--sm" data-delete>Supprimer</button>
            </div>
          </div>`).join('') + (list.length > 300 ? `<p class="muted">300 premiers résultats affichés sur ${list.length} : « Tout sélectionner » prend bien les ${list.length}. Affinez la recherche pour voir les autres.</p>` : '')
        : '<p class="empty">Aucun produit.</p>';
      $$('.prow').forEach((row) => {
        const p = products.find((item) => item.id === row.dataset.id);
        if (p) setFocus($('img', row), p.focus && p.focus[p.images[0]]);
      });
      drawBulk();
    }

    function drawBulk() {
      const n = listState.selected.size;
      $('#sel-count').textContent = n ? `${n} sélectionné${n > 1 ? 's' : ''}` : '';
      $('#bulk-actions').hidden = !n;
      const list = visible();
      $('#sel-all').checked = list.length > 0 && list.every((p) => listState.selected.has(p.id));
    }

    $('#f-search').addEventListener('input', (e) => { listState.q = e.target.value; drawRows(); });
    $('#f-cat').addEventListener('change', (e) => { listState.cat = e.target.value; drawRows(); });
    $('#f-sort').addEventListener('change', (e) => { listState.sort = e.target.value; drawRows(); });
    $('#f-offline').addEventListener('change', (e) => { listState.offline = e.target.checked; drawRows(); });
    $('.chips').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-word]');
      if (!chip) return;
      listState.q = chip.dataset.word;
      $('#f-search').value = listState.q;
      drawRows();
    });
    $('#sel-all').addEventListener('change', (e) => {
      for (const p of visible()) (e.target.checked ? listState.selected.add(p.id) : listState.selected.delete(p.id));
      drawRows();
    });

    $('#bulk-actions').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-bulk]');
      if (!btn) return;
      const action = btn.dataset.bulk;
      const ids = [...listState.selected];
      const body = { ids };
      if (action === 'category') {
        body.category = $('#bulk-cat').value.trim();
        if (!body.category) return toast('Indiquez la nouvelle catégorie.', true);
      } else if (action === 'show' || action === 'hide') {
        body.hidden = action === 'hide';
      } else if (action === 'delete') {
        if (!btn.dataset.confirm) {
          btn.dataset.confirm = '1';
          btn.textContent = `Confirmer : supprimer ${ids.length}`;
          setTimeout(() => { delete btn.dataset.confirm; btn.textContent = 'Supprimer'; }, 4000);
          return;
        }
        body.delete = true;
      }
      try {
        const res = await api('/bulk', { method: 'POST', body });
        toast(body.delete ? `${res.count} produit(s) supprimé(s).` : `${res.count} produit(s) modifié(s).`);
        listState.selected.clear();
        renderProducts();
      } catch (err) {
        toast(err.message, true);
      }
    });

    $('#plist').addEventListener('click', async (e) => {
      const row = e.target.closest('.prow');
      if (!row) return;
      const id = row.dataset.id;
      const sel = e.target.closest('[data-sel]');
      const move = e.target.closest('[data-move]');
      const del = e.target.closest('[data-delete]');

      if (sel) {
        if (sel.checked) listState.selected.add(id); else listState.selected.delete(id);
        drawBulk();
      } else if (move) {
        // Voisin dans la liste affichée : l'article prend sa place dans l'ordre général.
        const list = visible();
        const neighbour = list[list.findIndex((p) => p.id === id) + Number(move.dataset.move)];
        if (!neighbour) return;
        const ids = products.map((p) => p.id);
        const from = ids.indexOf(id);
        const to = ids.indexOf(neighbour.id);
        ids.splice(to, 0, ids.splice(from, 1)[0]);
        try {
          await api('/order', { method: 'PUT', body: { ids } });
          // Redessine sans recharger la page, pour garder la position à l'écran.
          products.splice(to, 0, products.splice(from, 1)[0]);
          drawRows();
        } catch (err) {
          toast(err.message, true);
        }
      } else if (del) {
        if (del.dataset.confirm) {
          try {
            await api(`/products/${encodeURIComponent(id)}`, { method: 'DELETE' });
            toast('Produit supprimé.');
            renderProducts();
          } catch (err) {
            toast(err.message, true);
          }
        } else {
          del.dataset.confirm = '1';
          del.textContent = 'Confirmer la suppression';
          setTimeout(() => { delete del.dataset.confirm; del.textContent = 'Supprimer'; }, 4000);
        }
      }
    });

    drawRows();
  }

  // ---------- Produits : formulaire ----------

  async function renderProductForm(id) {
    const isNew = id === 'nouveau';
    let product = { name: '', category: '', price: '', shortDescription: '', description: '', images: [], focus: {}, stock: 10 };
    if (!products.length) {
      try { products = await api('/products'); } catch (err) { return toast(err.message, true); }
    }
    if (!isNew) {
      product = products.find((p) => p.id === id);
      if (!product) {
        view.innerHTML = '<p class="empty">Produit introuvable. <a href="#produits">Retour à la liste</a></p>';
        return;
      }
      product = { ...product, images: [...product.images], focus: { ...product.focus } };
    }
    let categories = [];
    try {
      categories = (await api('/categories')).map((c) => c.name);
    } catch {
      categories = [...new Set(products.map((p) => p.category))];
    }

    view.innerHTML = `
      <div class="admin-head">
        <div>
          <h1>${isNew ? 'Nouveau produit' : 'Modifier le produit'}</h1>
          <p>${isNew ? 'Renseignez la fiche et ajoutez au moins une photo.' : escapeHtml(product.name)}</p>
        </div>
        <a class="btn btn--ghost" href="#produits">← Retour à la liste</a>
      </div>
      <form class="form form--card" id="pform">
        <div class="form-row">
          <div class="field">
            <label for="f-name">Nom du produit</label>
            <input id="f-name" required maxlength="120" value="${escapeHtml(product.name)}">
          </div>
          <div class="field">
            <label for="f-category">Catégorie</label>
            <input id="f-category" list="categories" maxlength="40" value="${escapeHtml(product.category)}" placeholder="Bracelets, Colliers…">
            <datalist id="categories">${categories.map((c) => `<option value="${escapeHtml(c)}">`).join('')}</datalist>
            <small>Les catégories servent aux filtres de la boutique.</small>
          </div>
        </div>
        <div class="form-row">
          <div class="field">
            <label for="f-price">Prix TTC (€)</label>
            <input id="f-price" type="number" step="0.01" min="0" required inputmode="decimal" value="${escapeHtml(product.price)}">
          </div>
          <div class="field">
            <label for="f-stock">Stock</label>
            <input id="f-stock" type="number" step="1" min="0" required inputmode="numeric" value="${escapeHtml(product.stock)}">
            <small>0 affiche « Épuisé » et bloque l'achat.</small>
          </div>
        </div>
        <div class="field">
          <label class="bigcheck"><input id="f-hidden" type="checkbox" ${product.hidden ? 'checked' : ''}> Masqué (hors ligne, invisible en boutique)</label>
        </div>
        <div class="field">
          <label for="f-short">Résumé (une ligne)</label>
          <input id="f-short" maxlength="120" value="${escapeHtml(product.shortDescription)}" placeholder="Olivier massif, fermoir aimanté">
        </div>
        <div class="field">
          <label for="f-desc">Description complète</label>
          <textarea id="f-desc" maxlength="2000">${escapeHtml(product.description)}</textarea>
        </div>
        <div class="field">
          <label>Photos <small>(la première est la photo principale)</small></label>
          <div class="photos" id="photos"></div>
          <div class="cropper" id="cropper" hidden></div>
          <label class="dropzone" id="dropzone">
            <input type="file" id="f-files" accept="image/*" multiple>
            <strong>Ajouter des photos</strong> : cliquez ou glissez vos images ici.<br>
            <small>JPG, PNG ou WebP, redimensionnées automatiquement.</small>
          </label>
        </div>
        <div class="form-actions">
          <button class="btn btn--primary btn--lg" type="submit">${isNew ? 'Créer le produit' : 'Enregistrer'}</button>
          <a class="btn btn--ghost" href="#produits">Annuler</a>
          <span class="spacer"></span>
          ${isNew ? '' : `<a class="btn btn--ghost btn--sm" href="/product.html?id=${encodeURIComponent(product.id)}" target="_blank" rel="noopener">Voir dans la boutique ↗</a>`}
        </div>
      </form>`;

    const photosEl = $('#photos');
    const renderPhotos = () => {
      photosEl.innerHTML = product.images.map((src, i) => `
        <div class="photo" data-index="${i}">
          <img src="${escapeHtml(src)}" alt="">
          ${i === 0 ? '<span class="photo__tag">Principale</span>' : ''}
          <div class="photo__actions">
            <button type="button" data-photo="crop" title="Recadrer la photo">◎</button>
            <button type="button" data-photo="up" title="Mettre avant" ${i === 0 ? 'disabled' : ''}>↑</button>
            <button type="button" class="del" data-photo="del" title="Retirer">✕</button>
          </div>
        </div>`).join('') || '<p class="muted">Aucune photo pour l\'instant.</p>';
      $$('.photo img', photosEl).forEach((img, i) => setFocus(img, product.focus[product.images[i]]));
    };
    renderPhotos();

    // Recadrage : on clique sur la partie de la photo à garder au centre du cadre carré de la boutique.
    // Les styles passent par le JS (et non style="") car la CSP interdit les styles en ligne.
    const cropEl = $('#cropper');
    let cropSrc = null;
    const updateCropper = () => {
      const f = product.focus[cropSrc] || { x: 50, y: 50 };
      const dot = $('#crop-dot');
      dot.style.left = `${f.x}%`;
      dot.style.top = `${f.y}%`;
      dot.hidden = Boolean(f.full);
      $('#crop-full').checked = Boolean(f.full);
      setFocus($('#crop-preview'), f);
      renderPhotos();
    };
    const closeCropper = () => {
      cropSrc = null;
      cropEl.hidden = true;
      cropEl.innerHTML = '';
    };
    const openCropper = (src) => {
      cropSrc = src;
      cropEl.hidden = false;
      cropEl.innerHTML = `
        <p><strong>Recadrer la photo</strong> : cliquez sur la partie à garder au centre du cadre.</p>
        <div class="cropper__body">
          <div class="cropper__pick" id="crop-pick"><img src="${escapeHtml(src)}" alt=""><span class="cropper__dot" id="crop-dot"></span></div>
          <div class="cropper__side">
            <div class="cropper__square"><img id="crop-preview" src="${escapeHtml(src)}" alt=""></div>
            <small>Aperçu dans la boutique</small>
            <label class="cropper__full"><input type="checkbox" id="crop-full"> Photo entière (sans rognage)</label>
          </div>
        </div>
        <div class="cropper__actions">
          <button type="button" class="btn btn--ghost btn--sm" data-crop="reset">Recentrer</button>
          <button type="button" class="btn btn--primary btn--sm" data-crop="done">Terminé</button>
        </div>`;
      updateCropper();
      cropEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    const setPoint = (patch) => {
      const f = { x: 50, y: 50, ...product.focus[cropSrc], ...patch };
      if (!f.full) delete f.full;
      if (f.full || f.x !== 50 || f.y !== 50) product.focus[cropSrc] = f;
      else delete product.focus[cropSrc];
      updateCropper();
    };
    const pickFocus = (e) => {
      const rect = $('#crop-pick img').getBoundingClientRect();
      const pct = (value, size) => Math.round(Math.min(100, Math.max(0, (value / size) * 100)));
      const x = pct(e.clientX - rect.left, rect.width);
      const y = pct(e.clientY - rect.top, rect.height);
      setPoint({ x, y });
    };
    cropEl.addEventListener('pointerdown', (e) => {
      const pick = e.target.closest('#crop-pick');
      if (!pick) return;
      e.preventDefault();
      pick.setPointerCapture(e.pointerId);
      pickFocus(e);
    });
    cropEl.addEventListener('pointermove', (e) => {
      const pick = $('#crop-pick');
      if (pick && pick.hasPointerCapture(e.pointerId)) pickFocus(e);
    });
    cropEl.addEventListener('change', (e) => {
      if (e.target.id === 'crop-full') setPoint({ full: e.target.checked });
    });
    cropEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-crop]');
      if (!btn) return;
      if (btn.dataset.crop === 'reset') {
        delete product.focus[cropSrc];
        updateCropper();
      } else {
        closeCropper();
      }
    });

    photosEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-photo]');
      if (!btn) return;
      const i = Number(btn.closest('.photo').dataset.index);
      if (btn.dataset.photo === 'crop') {
        openCropper(product.images[i]);
        return;
      }
      if (btn.dataset.photo === 'del') {
        delete product.focus[product.images[i]];
        product.images.splice(i, 1);
      } else if (i > 0) {
        product.images.splice(i - 1, 0, product.images.splice(i, 1)[0]);
      }
      closeCropper();
      renderPhotos();
    });

    const dropzone = $('#dropzone');
    const fileInput = $('#f-files');
    const uploadFiles = async (files) => {
      if (!files.length) return;
      const form = new FormData();
      Array.from(files).slice(0, 10).forEach((f) => form.append('photos', f));
      dropzone.classList.add('is-busy');
      toast(`Envoi de ${files.length} photo${files.length > 1 ? 's' : ''}…`);
      try {
        const data = await api('/upload', { method: 'POST', body: form });
        product.images.push(...data.images);
        renderPhotos();
        toast('Photos ajoutées. Pensez à enregistrer.');
      } catch (err) {
        toast(err.message, true);
      } finally {
        dropzone.classList.remove('is-busy');
        fileInput.value = '';
      }
    };
    fileInput.addEventListener('change', () => uploadFiles(fileInput.files));
    ['dragenter', 'dragover'].forEach((ev) => dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.add('is-over'); }));
    ['dragleave', 'drop'].forEach((ev) => dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.remove('is-over'); }));
    dropzone.addEventListener('drop', (e) => uploadFiles(e.dataTransfer.files));

    $('#pform').addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = {
        name: $('#f-name').value,
        category: $('#f-category').value,
        price: $('#f-price').value,
        stock: $('#f-stock').value,
        stockLoaded: product.stock,
        shortDescription: $('#f-short').value,
        description: $('#f-desc').value,
        images: product.images,
        focus: product.focus,
        hidden: $('#f-hidden').checked,
      };
      try {
        await api(isNew ? '/products' : `/products/${encodeURIComponent(product.id)}`, { method: isNew ? 'POST' : 'PUT', body });
        products = [];
        toast(isNew ? 'Produit créé.' : 'Modifications enregistrées.');
        location.hash = '#produits';
      } catch (err) {
        toast(err.message, true);
      }
    });
  }

  // ---------- Catégories ----------

  async function renderCategories() {
    view.innerHTML = '<p class="muted">Chargement…</p>';
    let categories;
    try {
      categories = await api('/categories');
    } catch (err) {
      view.innerHTML = `<p class="empty">${escapeHtml(err.message)}</p>`;
      return;
    }

    view.innerHTML = `
      <div class="admin-head">
        <div>
          <h1>Catégories</h1>
          <p>L'ordre ci-dessous est celui des filtres de la boutique. Renommer une catégorie s'applique à tous ses produits ; donner le nom d'une catégorie existante fusionne les deux. Une catégorie vide n'apparaît pas dans la boutique tant qu'elle n'a pas de produit.</p>
        </div>
      </div>
      <form class="form form--card cat-add" id="cat-add">
        <div class="field">
          <label for="cat-new">Nouvelle catégorie</label>
          <div class="cat-add__row">
            <input id="cat-new" maxlength="40" required placeholder="Par exemple : Broches">
            <button class="btn btn--primary" type="submit">+ Ajouter</button>
          </div>
        </div>
      </form>
      <div class="plist" id="clist">
        ${categories.length ? categories.map((c, i) => `
          <form class="prow prow--cat" data-from="${escapeHtml(c.name)}">
            <div>
              <h3 class="prow__name">${escapeHtml(c.name)}</h3>
              <p class="prow__meta"><span>${c.count ? `${c.count} produit${c.count > 1 ? 's' : ''}` : 'Aucun produit (invisible dans la boutique)'}</span></p>
            </div>
            <div class="prow__actions">
              <button type="button" class="btn btn--ghost btn--sm" data-move="-1" ${i === 0 ? 'disabled' : ''} aria-label="Monter">↑</button>
              <button type="button" class="btn btn--ghost btn--sm" data-move="1" ${i === categories.length - 1 ? 'disabled' : ''} aria-label="Descendre">↓</button>
              <input class="cat-input" value="${escapeHtml(c.name)}" maxlength="40" aria-label="Nouveau nom" list="cat-names">
              <button class="btn btn--primary btn--sm" type="submit">Renommer</button>
              ${c.count === 0 ? '<button type="button" class="btn btn--danger btn--sm" data-delete>Supprimer</button>' : ''}
            </div>
          </form>`).join('')
        : '<p class="empty">Aucune catégorie pour l\'instant.</p>'}
      </div>
      <datalist id="cat-names">${categories.map((c) => `<option value="${escapeHtml(c.name)}">`).join('')}</datalist>`;

    $('#cat-add').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const data = await api('/categories', { method: 'POST', body: { name: $('#cat-new').value } });
        toast(`Catégorie « ${data.name} » ajoutée.`);
        renderCategories();
      } catch (err) {
        toast(err.message, true);
      }
    });

    $('#clist').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target.closest('.prow--cat');
      const from = form.dataset.from;
      const to = $('.cat-input', form).value.trim();
      if (!to || to === from) return;
      try {
        const data = await api('/categories', { method: 'PUT', body: { from, to } });
        products = [];
        toast(data.merged ? `Fusionnée : ${data.updated} produit${data.updated > 1 ? 's' : ''} déplacé${data.updated > 1 ? 's' : ''}.` : `Catégorie renommée en « ${to} ».`);
        renderCategories();
      } catch (err) {
        toast(err.message, true);
      }
    });

    $('#clist').addEventListener('click', async (e) => {
      const form = e.target.closest('.prow--cat');
      if (!form) return;
      const name = form.dataset.from;
      const move = e.target.closest('[data-move]');
      const del = e.target.closest('[data-delete]');
      try {
        if (move) {
          const names = categories.map((c) => c.name);
          const from = names.indexOf(name);
          const to = from + Number(move.dataset.move);
          if (to < 0 || to >= names.length) return;
          names.splice(to, 0, names.splice(from, 1)[0]);
          await api('/categories/order', { method: 'PUT', body: { names } });
          renderCategories();
        } else if (del) {
          await api(`/categories/${encodeURIComponent(name)}`, { method: 'DELETE' });
          toast('Catégorie supprimée.');
          renderCategories();
        }
      } catch (err) {
        toast(err.message, true);
      }
    });
  }

  // ---------- Commandes ----------

  function formatAddress(shipping) {
    const a = shipping?.address;
    if (!a) return '';
    return [shipping.name, a.line1, a.line2, `${a.postal_code || ''} ${a.city || ''}`.trim(), a.country].filter(Boolean).join('\n');
  }

  async function renderOrders() {
    view.innerHTML = '<p class="muted">Chargement…</p>';
    let data;
    try {
      data = await api('/orders');
    } catch (err) {
      view.innerHTML = `<p class="empty">${escapeHtml(err.message)}</p>`;
      return;
    }
    const note = data.source === 'stripe'
      ? 'Les 50 dernières commandes payées, lues directement depuis Stripe.'
      : status.paymentsEnabled
        ? 'Commandes enregistrées par le webhook Stripe.'
        : 'Stripe n\'est pas encore activé : les commandes apparaîtront ici une fois la clé renseignée.';

    view.innerHTML = `
      <div class="admin-head">
        <div><h1>Commandes</h1><p>${note}</p></div>
      </div>
      <div class="orders">
        ${data.orders.length ? data.orders.map((o) => `
          <article class="order">
            <div class="order__head">
              <strong>${money.format(o.total)}</strong>
              <span>${escapeHtml(o.name || o.email || 'Client')}${o.name && o.email ? ` · ${escapeHtml(o.email)}` : ''}</span>
              <span class="tag ${o.status === 'paid' ? 'tag--ok' : o.status === 'failed' ? 'tag--out' : 'tag--low'}">${{ paid: 'Payée', unpaid: 'Paiement en attente', failed: 'Paiement refusé' }[o.status] || escapeHtml(o.status)}</span>
              <span class="order__date">${dateFmt.format(new Date(o.date))}</span>
            </div>
            ${o.alert ? `<p class="order__alert">⚠ ${escapeHtml(o.alert)}</p>` : ''}
            <div class="order__body">
              ${o.items?.length ? `<div><h4>Articles</h4><ul>${o.items.map((it) => `<li>${escapeHtml(it.name)} × ${it.quantity} — ${money.format(it.amount)}</li>`).join('')}</ul></div>` : ''}
              ${o.delivery === 'pickup'
    ? `<div><h4>Remise en main propre</h4><p>${o.phone ? `Téléphone : ${escapeHtml(o.phone)}` : 'Contacter le client par e-mail'}</p></div>`
    : o.delivery === 'relay'
      ? `<div><h4>Point relais Mondial Relay</h4><p>${escapeHtml(o.relay || 'Relais non précisé')}${o.phone ? `<br>Téléphone : ${escapeHtml(o.phone)}` : ''}</p><address>${escapeHtml(formatAddress(o.shipping))}</address></div>`
      : formatAddress(o.shipping) ? `<div><h4>Livraison</h4><address>${escapeHtml(formatAddress(o.shipping))}</address></div>` : ''}
            </div>
          </article>`).join('')
        : '<p class="empty">Aucune commande pour le moment.</p>'}
      </div>`;
  }

  // ---------- Messages ----------

  async function renderMessages() {
    view.innerHTML = '<p class="muted">Chargement…</p>';
    let list;
    try {
      list = await api('/messages');
    } catch (err) {
      view.innerHTML = `<p class="empty">${escapeHtml(err.message)}</p>`;
      return;
    }
    view.innerHTML = `
      <div class="admin-head"><div><h1>Messages</h1><p>Envoyés depuis le formulaire de contact. Répondez avec le bouton : il ouvre votre messagerie.</p></div></div>
      <div class="orders">
        ${list.length ? list.map((m) => `
          <article class="order" data-id="${escapeHtml(m.id)}">
            <div class="order__head">
              <strong>${escapeHtml(m.name)}</strong>
              <span>${escapeHtml(m.email)}</span>
              <span class="order__date">${dateFmt.format(new Date(m.date))}</span>
            </div>
            <p class="prewrap">${escapeHtml(m.message)}</p>
            <p>
              <a class="btn btn--primary btn--sm" href="mailto:${escapeHtml(m.email)}?subject=${encodeURIComponent('Bijoux : votre message')}">Répondre</a>
              <button type="button" class="btn btn--danger btn--sm" data-delete>Supprimer</button>
            </p>
          </article>`).join('') : '<p class="empty">Aucun message pour le moment.</p>'}
      </div>`;
    view.onclick = async (e) => {
      const del = e.target.closest('[data-delete]');
      const card = e.target.closest('[data-id]');
      if (!del || !card) return;
      if (!del.dataset.confirm) {
        del.dataset.confirm = '1';
        del.textContent = 'Confirmer la suppression';
        setTimeout(() => { delete del.dataset.confirm; del.textContent = 'Supprimer'; }, 4000);
        return;
      }
      try {
        await api(`/messages/${encodeURIComponent(card.dataset.id)}`, { method: 'DELETE' });
        renderMessages();
      } catch (err) {
        toast(err.message, true);
      }
    };
  }

  // ---------- Rendez-vous ----------

  async function renderRdv() {
    view.innerHTML = '<p class="muted">Chargement…</p>';
    let data;
    try {
      data = await api('/rdv');
    } catch (err) {
      view.innerHTML = `<p class="empty">${escapeHtml(err.message)}</p>`;
      return;
    }
    const dayNames = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
    const typeNames = { retrait: 'Remise en main propre', telephone: 'Appel téléphonique' };
    const dayFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
    const settingsForm = (type, title) => {
      const s = data.settings[type];
      return `
      <h2 class="spaced">${title}</h2>
      <form class="form rdv-settings" data-type="${type}">
        ${type === 'telephone' ? `<div class="field"><label>Lien Calendly (facultatif)</label><input name="calendlyUrl" type="url" placeholder="https://calendly.com/votre-nom/appel" value="${escapeHtml(s.calendlyUrl || '')}"><small>S'il est rempli, la page « Rendez-vous téléphonique » renvoie vers Calendly et le calendrier ci-dessous n'est plus proposé aux clients. Laissez vide pour utiliser le calendrier de la boutique.</small></div>` : ''}
        <div class="field">
          <label>Jours ouverts</label>
          <div class="daychecks">${dayNames.map((n, i) => `<label class="bigcheck"><input type="checkbox" name="day" value="${i + 1}" ${s.days.includes(i + 1) ? 'checked' : ''}> ${n}</label>`).join('')}</div>
        </div>
        <div class="form-row">
          <div class="field"><label>De</label><input name="start" type="time" value="${escapeHtml(s.start)}" required></div>
          <div class="field"><label>À</label><input name="end" type="time" value="${escapeHtml(s.end)}" required></div>
        </div>
        <div class="form-row">
          <div class="field"><label>Durée d'un rendez-vous</label>
            <select name="duration">${[10, 15, 20, 30, 45, 60].map((d) => `<option value="${d}" ${d === s.duration ? 'selected' : ''}>${d} minutes</option>`).join('')}</select></div>
          <div class="field"><label>Délai minimum avant un rendez-vous (heures)</label><input name="noticeHours" type="number" min="0" max="720" value="${s.noticeHours}"></div>
        </div>
        <div class="form-row">
          <div class="field"><label>Réservable jusqu'à (jours à l'avance)</label><input name="horizonDays" type="number" min="1" max="120" value="${s.horizonDays}"></div>
          <div class="field"><label>Jours fermés (un par ligne, AAAA-MM-JJ)</label><textarea name="closedDates" rows="3" placeholder="2026-12-25">${escapeHtml(s.closedDates.join('\n'))}</textarea></div>
        </div>
        <div class="form__actions"><button type="submit" class="btn btn--primary">Enregistrer</button></div>
      </form>`;
    };
    view.innerHTML = `
      <div class="admin-head"><div><h1>Rendez-vous</h1><p>Page de réservation : <a href="/rendez-vous.html" target="_blank" rel="noopener">/rendez-vous.html ↗</a>. Un créneau pris pour un type n'est plus proposé pour l'autre.</p></div></div>

      <h2>À venir (${data.bookings.length})</h2>
      <div class="orders">
        ${data.bookings.length ? data.bookings.map((b) => `
          <article class="order" data-id="${escapeHtml(b.id)}">
            <div class="order__head">
              <strong>${escapeHtml(dayFmt.format(new Date(`${b.date}T12:00:00Z`)))} à ${escapeHtml(b.time.replace(':', 'h'))}</strong>
              <span class="tag ${b.type === 'telephone' ? 'tag--low' : 'tag--ok'}">${typeNames[b.type] || typeNames.retrait}</span>
              <span>${escapeHtml(b.name)}</span>
              <span>${escapeHtml(b.email)}${b.phone ? ` · ${escapeHtml(b.phone)}` : ''}</span>
            </div>
            ${b.type === 'telephone' && b.phone ? `<p><strong>À rappeler au ${escapeHtml(b.phone)}</strong></p>` : ''}
            ${b.order ? `<p>Commande Stripe …${escapeHtml(b.order.slice(-8))}</p>` : ''}
            ${b.note ? `<p>${escapeHtml(b.note)}</p>` : ''}
            <p>
              <a class="btn btn--ghost btn--sm" href="mailto:${escapeHtml(b.email)}?subject=${encodeURIComponent('Bijoux : votre rendez-vous')}">Écrire au client</a>
              <button type="button" class="btn btn--danger btn--sm" data-cancel>Annuler</button>
            </p>
          </article>`).join('') : '<p class="empty">Aucun rendez-vous à venir.</p>'}
      </div>
      ${settingsForm('retrait', 'Horaires : remise en main propre')}
      ${settingsForm('telephone', 'Horaires : appels téléphoniques')}`;

    $$('.rdv-settings').forEach((form) => form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = form.elements;
      try {
        await api(`/rdv/settings/${form.dataset.type}`, { method: 'PUT', body: {
          days: $$('input[name=day]:checked', form).map((i) => Number(i.value)),
          start: f.start.value,
          end: f.end.value,
          duration: Number(f.duration.value),
          noticeHours: Number(f.noticeHours.value),
          horizonDays: Number(f.horizonDays.value),
          calendlyUrl: f.calendlyUrl ? f.calendlyUrl.value : undefined,
          closedDates: f.closedDates.value.split('\n').map((l) => l.trim()).filter(Boolean),
        } });
        toast('Horaires enregistrés.');
        renderRdv();
      } catch (err) {
        toast(err.message, true);
      }
    }));

    view.onclick = async (e) => {
      const btn = e.target.closest('[data-cancel]');
      const card = e.target.closest('[data-id]');
      if (!btn || !card) return;
      if (!btn.dataset.confirm) {
        btn.dataset.confirm = '1';
        btn.textContent = "Confirmer l'annulation";
        setTimeout(() => { delete btn.dataset.confirm; btn.textContent = 'Annuler'; }, 4000);
        return;
      }
      try {
        await api(`/rdv/${encodeURIComponent(card.dataset.id)}`, { method: 'DELETE' });
        toast('Rendez-vous annulé.');
        renderRdv();
      } catch (err) {
        toast(err.message, true);
      }
    };
  }

  // ---------- Accueil ----------

  const HOME_DEFAULTS = {
    title: "Des bijoux en bois,\nfaçonnés à la main.",
    text: "Bracelets, colliers, boucles d'oreilles et bagues taillés dans des bois nobles : chaque pièce est unique. Livraison en France et en Europe, paiement sécurisé par carte bancaire.",
  };

  async function renderHomeTexts() {
    view.innerHTML = '<p class="muted">Chargement…</p>';
    let home;
    try {
      home = await api('/pages/accueil');
    } catch (err) {
      view.innerHTML = `<p class="empty">${escapeHtml(err.message)}</p>`;
      return;
    }
    view.innerHTML = `
      <div class="admin-head"><div><h1>Accueil</h1><p>Le grand titre et le texte en haut de la boutique. <a href="/" target="_blank" rel="noopener">Voir la boutique ↗</a></p></div></div>
      <form id="home-form" class="form">
        <div class="field">
          <label for="h-title">Grand titre</label>
          <textarea id="h-title" rows="3" maxlength="120">${escapeHtml(home.title || HOME_DEFAULTS.title)}</textarea>
          <small>Un retour à la ligne dans le champ donne un retour à la ligne sur le site.</small>
        </div>
        <div class="field">
          <label for="h-text">Texte sous le titre</label>
          <textarea id="h-text" rows="4" maxlength="500">${escapeHtml(home.text || HOME_DEFAULTS.text)}</textarea>
        </div>
        <div class="form__actions"><button type="submit" class="btn btn--primary">Enregistrer</button></div>
      </form>`;
    $('#home-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/pages/accueil', { method: 'PUT', body: { title: $('#h-title').value, text: $('#h-text').value } });
        toast('Accueil enregistré.');
      } catch (err) {
        toast(err.message, true);
      }
    });
  }

  // ---------- Conditions de vente ----------

  async function renderCgv() {
    view.innerHTML = '<p class="muted">Chargement…</p>';
    let page;
    try {
      page = await api('/pages/conditions-de-vente');
    } catch (err) {
      view.innerHTML = `<p class="empty">${escapeHtml(err.message)}</p>`;
      return;
    }
    view.innerHTML = `
      <div class="admin-head">
        <div>
          <h1>Conditions de vente</h1>
          <p>${page.custom ? `Texte modifié le ${dateFmt.format(new Date(page.updatedAt))}.` : "Texte d'origine (jamais modifié)."} <a href="/conditions-de-vente.html" target="_blank" rel="noopener">Voir la page ↗</a></p>
        </div>
      </div>
      <form id="cgv-form" class="form">
        <div class="field">
          <label for="cgv-text">Texte de la page</label>
          <textarea id="cgv-text" class="cgv-text" spellcheck="true">${escapeHtml(page.text)}</textarea>
          <small>Pour un titre, commencez la ligne par <code>## </code>. Pour une liste, commencez chaque ligne par <code>- </code>. Laissez une ligne vide entre deux paragraphes. Un lien s'écrit <code>[texte](https://adresse)</code>.</small>
        </div>
        <div class="form__actions">
          <button type="submit" class="btn btn--primary">Enregistrer</button>
          ${page.custom ? '<button type="button" class="btn btn--ghost" id="cgv-reset">Revenir au texte d\'origine</button>' : ''}
        </div>
      </form>`;
    $('#cgv-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/pages/conditions-de-vente', { method: 'PUT', body: { text: $('#cgv-text').value } });
        toast('Conditions de vente enregistrées.');
        renderCgv();
      } catch (err) {
        toast(err.message, true);
      }
    });
    const reset = $('#cgv-reset');
    if (reset) {
      reset.addEventListener('click', async () => {
        if (!reset.dataset.confirm) {
          reset.dataset.confirm = '1';
          reset.textContent = 'Confirmer : perdre mes modifications';
          setTimeout(() => { delete reset.dataset.confirm; reset.textContent = "Revenir au texte d'origine"; }, 4000);
          return;
        }
        try {
          await api('/pages/conditions-de-vente', { method: 'DELETE' });
          toast("Texte d'origine rétabli.");
          renderCgv();
        } catch (err) {
          toast(err.message, true);
        }
      });
    }
  }

  // ---------- Mot de passe ----------

  function renderAccount() {
    view.innerHTML = `
      <div class="admin-head"><div><h1>Mot de passe</h1><p>Changez le mot de passe de l'administration.</p></div></div>
      <form class="form form--card form--narrow" id="pwform">
        <div class="field"><label for="cur">Mot de passe actuel</label><input id="cur" type="password" autocomplete="current-password" required></div>
        <div class="field"><label for="new1">Nouveau mot de passe</label><input id="new1" type="password" autocomplete="new-password" required minlength="8"></div>
        <div class="field"><label for="new2">Confirmez le nouveau mot de passe</label><input id="new2" type="password" autocomplete="new-password" required minlength="8"></div>
        <div class="form-actions"><button class="btn btn--primary" type="submit">Changer le mot de passe</button></div>
      </form>`;
    $('#pwform').addEventListener('submit', async (e) => {
      e.preventDefault();
      if ($('#new1').value !== $('#new2').value) return toast('Les deux nouveaux mots de passe ne correspondent pas.', true);
      try {
        await api('/password', { method: 'POST', body: { current: $('#cur').value, next: $('#new1').value } });
        toast('Mot de passe modifié.');
        location.hash = '#produits';
      } catch (err) {
        toast(err.message, true);
      }
    });
  }

  // ---------- Navigation ----------

  function render() {
    if (!status.authenticated) return renderAuth();
    nav.hidden = false;
    const [route, arg] = location.hash.replace(/^#/, '').split('/');
    $$('[data-nav]', nav).forEach((a) => a.classList.toggle('is-active', a.dataset.nav === (route || 'produits') || (route === 'produit' && a.dataset.nav === 'produits')));
    if (route === 'produit' && arg) return renderProductForm(decodeURIComponent(arg));
    if (route === 'categories') return renderCategories();
    if (route === 'commandes') return renderOrders();
    if (route === 'messages') return renderMessages();
    if (route === 'rdv') return renderRdv();
    if (route === 'accueil') return renderHomeTexts();
    if (route === 'cgv') return renderCgv();
    if (route === 'compte') return renderAccount();
    return renderProducts();
  }

  window.addEventListener('hashchange', render);

  $('#logout').addEventListener('click', async () => {
    await api('/logout', { method: 'POST' }).catch(() => {});
    status.authenticated = false;
    location.hash = '';
    render();
  });

  document.addEventListener('DOMContentLoaded', async () => {
    try {
      status = await api('/status');
    } catch {
      view.innerHTML = '<p class="empty">Impossible de joindre le serveur.</p>';
      return;
    }
    render();
  });
})();
