/* Boutique : catalogue, panier (localStorage) et paiement. */
(() => {
  'use strict';

  const { t, locale } = window.i18n;

  const CART_KEY = 'boutique-cart';
  const LAST_ORDER_KEY = 'boutique-last-order';

  let config = { currency: 'eur', paymentsEnabled: false };
  let formatter = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' });
  let productsPromise = null;

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  // ---------- Utilitaires ----------

  // Cadrage des photos : le point choisi dans l'admin reste visible dans le cadre carré.
  // Appliqué en JS (et non via style="") car la CSP interdit les styles en ligne.
  const focusAttr = (p, src) => {
    const f = p.focus && p.focus[src];
    return f ? ` data-focus="${Number(f.x)} ${Number(f.y)}${f.full ? ' full' : ''}"` : '';
  };
  const applyFocus = (root) => {
    root.querySelectorAll('img').forEach((img) => {
      const [x, y, full] = (img.dataset.focus || '').split(' ');
      img.style.objectPosition = x ? `${x}% ${y}%` : '';
      img.style.objectFit = full ? 'contain' : '';
    });
  };

  const formatPrice = (amount) => formatter.format(amount);

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (ch) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
    ));
  }

  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  // Quantité maximale commandable : jamais plus que le stock (ni plus de 99).
  const maxQty = (product) => clamp(Number.isInteger(product.stock) ? product.stock : 99, 1, 99);

  let toastTimer;
  function toast(message, link) {
    const el = $('#toast');
    if (!el) return;
    el.innerHTML = escapeHtml(message) + (link ? ` <a href="${link.href}">${escapeHtml(link.label)}</a>` : '');
    el.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-visible'), 3000);
  }

  async function loadConfig() {
    try {
      const res = await fetch('/api/config');
      if (!res.ok) return;
      config = await res.json();
      formatter = new Intl.NumberFormat(locale, { style: 'currency', currency: config.currency.toUpperCase() });
    } catch {
      // Valeurs par défaut conservées.
    }
  }

  function loadProducts() {
    if (!productsPromise) {
      productsPromise = fetch('/api/products').then((res) => {
        if (!res.ok) throw new Error(t('Impossible de charger le catalogue.'));
        return res.json();
      }).then((list) => list.map((p) => ({ ...p, name: t(p.name), shortDescription: translateShort(p), description: t(p.description || '') })));
    }
    return productsPromise;
  }

  // La description courte est souvent le début de la description longue : on reprend alors sa traduction.
  function translateShort(p) {
    const short = p.shortDescription || '';
    const long = p.description || '';
    if (!short || !long.startsWith(short) || t(long) === long) return t(short);
    const out = t(long);
    return out.length > 120 ? `${out.slice(0, 119).trimEnd()}…` : out;
  }

  // Messages du serveur, dont ceux qui citent un produit.
  function serverError(message) {
    let m = /^« (.+) » est épuisé\.$/.exec(message);
    if (m) return t('« {x} » est épuisé.', { x: t(m[1]) });
    m = /^« (.+) » : il ne reste que (\d+) exemplaires? en stock\.$/.exec(message);
    if (m) return t('« {x} » : quantité demandée supérieure au stock ({n}).', { x: t(m[1]), n: m[2] });
    return t(message);
  }

  // ---------- Panier ----------

  function getCart() {
    try {
      const cart = JSON.parse(localStorage.getItem(CART_KEY));
      return Array.isArray(cart) ? cart : [];
    } catch {
      return [];
    }
  }

  function saveCart(cart) {
    localStorage.setItem(CART_KEY, JSON.stringify(cart));
    updateCartBadge();
  }

  // Ajoute au panier sans dépasser le stock ; renvoie la quantité réellement ajoutée.
  function addToCart(product, quantity = 1) {
    const cart = getCart();
    const max = maxQty(product);
    const line = cart.find((l) => l.id === product.id);
    const before = line ? line.quantity : 0;
    const after = clamp(before + quantity, 1, max);
    if (line) line.quantity = after;
    else cart.push({ id: product.id, quantity: after });
    saveCart(cart);
    return after - before;
  }

  function addedToast(added) {
    if (added > 0) toast(t('Ajouté au panier'), { href: '/cart.html', label: t('Voir le panier') });
    else toast(t('Quantité maximale déjà dans le panier'), { href: '/cart.html', label: t('Voir le panier') });
  }

  function setQuantity(product, quantity) {
    saveCart(getCart().map((l) => (l.id === product.id ? { ...l, quantity: clamp(quantity, 1, maxQty(product)) } : l)));
  }

  function removeFromCart(id) {
    saveCart(getCart().filter((l) => l.id !== id));
  }

  function clearCart() {
    saveCart([]);
  }

  function cartCount() {
    return getCart().reduce((n, l) => n + l.quantity, 0);
  }

  function updateCartBadge() {
    const n = cartCount();
    $$('[data-cart-count]').forEach((el) => {
      el.textContent = n;
      el.hidden = n === 0;
    });
  }

  // ---------- Rendu ----------

  const productUrl = (p) => `/product.html?id=${encodeURIComponent(p.id)}`;

  function productCard(p) {
    const soldOut = p.stock === 0;
    return `
      <article class="card">
        <a class="card__image" href="${productUrl(p)}">
          <img src="${escapeHtml(p.images[0])}" alt="${escapeHtml(p.name)}" loading="lazy"${focusAttr(p, p.images[0])}>
        </a>
        <div class="card__body">
          <span class="card__category">${escapeHtml(t(p.category))}</span>
          <h3 class="card__title"><a href="${productUrl(p)}">${escapeHtml(p.name)}</a></h3>
          <p class="card__desc">${escapeHtml(p.shortDescription)}</p>
          <div class="card__footer">
            <span class="price">${formatPrice(p.price)}</span>
            <button class="btn btn--primary" data-add="${escapeHtml(p.id)}" ${soldOut ? 'disabled' : ''}>
              ${soldOut ? t('Épuisé') : t('Ajouter')}
            </button>
          </div>
        </div>
      </article>`;
  }

  function orderLines(items, total) {
    return `
      <ul class="order-lines">
        ${items.map((l) => `<li><span>${escapeHtml(l.name)} × ${l.quantity}</span><span>${formatPrice(l.amount)}</span></li>`).join('')}
        <li class="total"><span>${t('Total')}</span><span>${formatPrice(total)}</span></li>
      </ul>`;
  }

  // ---------- Page d'accueil ----------

  async function initHome() {
    const grid = $('#product-grid');
    const filters = $('#category-filters');

    // Titre et texte de l'accueil modifiables dans l'administration (sinon, ceux de la page).
    fetch('/api/pages/accueil').then((res) => (res.ok ? res.json() : null)).then((home) => {
      if (!home) return;
      if (home.title) {
        const h1 = $('.hero h1');
        h1.textContent = t(home.title); // les retours à la ligne sont conservés par le style
        h1.classList.add('hero__custom');
      }
      if (home.text) $('.hero p').textContent = t(home.text);
    }).catch(() => {});

    let products;
    try {
      products = await loadProducts();
    } catch (err) {
      grid.innerHTML = `<p class="empty">${escapeHtml(err.message)}</p>`;
      return;
    }

    // Ordre des filtres défini dans l'administration (repli : ordre d'apparition des produits).
    let ordered = [];
    try {
      const res = await fetch('/api/categories');
      if (res.ok) ordered = await res.json();
    } catch {
      // Repli ci-dessous.
    }
    const fromProducts = [...new Set(products.map((p) => p.category))];
    const requested = new URLSearchParams(location.search).get('categorie');
    const categories = ['Tous', ...ordered.filter((c) => fromProducts.includes(c)), ...fromProducts.filter((c) => !ordered.includes(c))];
    const initial = categories.includes(requested) ? requested : 'Tous';
    filters.innerHTML = categories
      .map((c) => `<button class="chip${c === initial ? ' is-active' : ''}" data-category="${escapeHtml(c)}">${escapeHtml(t(c === 'Tous' ? 'Nouveautés' : c))}</button>`)
      .join('');

    // Tranches de prix : seules celles qui contiennent des produits sont proposées.
    const RANGES = [
      { label: 'Tous les prix', min: 0, max: Infinity },
      { label: 'Moins de 5 €', min: 0, max: 5 },
      { label: 'De 5 à 10 €', min: 5, max: 10 },
      { label: 'De 10 à 20 €', min: 10, max: 20 },
      { label: '20 € et plus', min: 20, max: Infinity },
    ];
    const inRange = (p, r) => p.price >= r.min && p.price < r.max;
    const ranges = RANGES.filter((r, i) => i === 0 || products.some((p) => inRange(p, r)));
    const priceBar = document.createElement('div');
    priceBar.className = 'filters filters--price';
    priceBar.setAttribute('aria-label', t('Filtrer par prix'));
    priceBar.innerHTML = ranges.map((r, i) => `<button type="button" class="chip chip--special${i === 0 ? ' is-active' : ''}" data-range="${i}">${escapeHtml(t(r.label))}</button>`).join('');
    filters.after(priceBar);

    // 50 articles à la fois. « Nouveautés » : les derniers ajoutés d'abord, puis l'ordre de la boutique.
    const PAGE = 50;
    let shown = PAGE;
    let category = initial;
    let range = ranges[0];
    const more = document.createElement('div');
    more.className = 'more';
    grid.after(more);
    const render = () => {
      let list = products.filter((p) => (category === 'Tous' || p.category === category) && inRange(p, range));
      if (category === 'Tous') {
        const dated = list.filter((p) => p.addedAt).sort((a, b) => b.addedAt.localeCompare(a.addedAt));
        list = [...dated, ...list.filter((p) => !p.addedAt)];
      }
      grid.innerHTML = list.length ? list.slice(0, shown).map(productCard).join('') : `<p class="empty">${t('Aucun produit pour ce choix.')}</p>`;
      more.innerHTML = list.length > shown ? `<button type="button" class="btn btn--ghost btn--lg" data-more>${t('Voir plus')} (${list.length - shown})</button>` : '';
      applyFocus(grid);
    };
    render();
    more.addEventListener('click', (e) => {
      if (!e.target.closest('[data-more]')) return;
      shown += PAGE;
      render();
    });

    filters.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-category]');
      if (!chip) return;
      $$('.chip', filters).forEach((c) => c.classList.toggle('is-active', c === chip));
      category = chip.dataset.category;
      shown = PAGE;
      render();
    });
    priceBar.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-range]');
      if (!chip) return;
      $$('.chip', priceBar).forEach((c) => c.classList.toggle('is-active', c === chip));
      range = ranges[Number(chip.dataset.range)];
      shown = PAGE;
      render();
    });
  }

  // ---------- Fiche produit ----------

  async function initProduct() {
    const root = $('#product');
    const id = new URLSearchParams(location.search).get('id');

    let product;
    try {
      product = (await loadProducts()).find((p) => p.id === id);
    } catch {
      // Géré ci-dessous.
    }
    if (!product) {
      root.innerHTML = `<div class="empty"><p>${t('Ce produit est introuvable.')}</p><a class="btn btn--primary" href="/">${t('Retour à la boutique')}</a></div>`;
      return;
    }

    document.title = `${product.name} · Bijoux`;
    const soldOut = product.stock === 0;
    const thumbs = product.images.length > 1
      ? `<div class="gallery__thumbs">${product.images.map((src, i) => `
          <button type="button" class="gallery__thumb${i === 0 ? ' is-active' : ''}" data-src="${escapeHtml(src)}" aria-label="${t('Photo {x}', { x: i + 1 })}">
            <img src="${escapeHtml(src)}" alt="" loading="lazy"${focusAttr(product, src)}>
          </button>`).join('')}</div>`
      : '';

    root.innerHTML = `
      <div class="gallery">
        <div class="gallery__main"><img id="main-image" src="${escapeHtml(product.images[0])}" alt="${escapeHtml(product.name)}"${focusAttr(product, product.images[0])}></div>
        ${thumbs}
      </div>
      <div class="product-info">
        <nav class="breadcrumb" aria-label="${t("Fil d'Ariane")}">
          <ol>
            <li><a href="/">${t('Boutique')}</a></li>
            <li><a href="/?categorie=${encodeURIComponent(product.category)}">${escapeHtml(t(product.category))}</a></li>
            <li aria-current="page">${escapeHtml(product.name)}</li>
          </ol>
        </nav>
        <div><span class="card__category">${escapeHtml(t(product.category))}</span></div>
        <h1>${escapeHtml(product.name)}</h1>
        <p class="price price--lg">${formatPrice(product.price)}</p>
        <p class="product-info__desc">${escapeHtml(product.description)}</p>
        <p class="stock ${soldOut ? 'out' : 'in'}">${soldOut ? t('Épuisé') : t('En stock')}</p>
        <div class="add-row">
          <div class="qty" aria-label="${t('Quantité')}">
            <button type="button" data-qty="-1" aria-label="${t('Diminuer')}">−</button>
            <input id="qty" type="number" min="1" max="${maxQty(product)}" value="1" inputmode="numeric">
            <button type="button" data-qty="1" aria-label="${t('Augmenter')}">+</button>
          </div>
          <button class="btn btn--primary btn--lg" id="add-btn" ${soldOut ? 'disabled' : ''}>${t('Ajouter au panier')}</button>
        </div>
      </div>`;

    applyFocus(root);

    // Zoom façon Amazon : une loupe sur la photo, la zone agrandie s'affiche à côté.
    // Sur téléphone ou petit écran : toucher la photo l'ouvre en plein écran.
    const mainBox = $('.gallery__main', root);
    const wide = window.matchMedia('(hover: hover) and (pointer: fine) and (min-width: 860px)');
    const ZOOM = 2.5;
    let lens = null;
    let pane = null;
    const hideZoom = () => { lens?.remove(); pane?.remove(); lens = pane = null; };
    const moveZoom = (e) => {
      if (!wide.matches) return;
      const mainImg = $('#main-image', root);
      const r = mainBox.getBoundingClientRect();
      if (!lens) {
        lens = document.createElement('div');
        lens.className = 'zoom-lens';
        pane = document.createElement('div');
        pane.className = 'zoom-pane';
        const big = document.createElement('img');
        big.alt = '';
        big.src = mainImg.src;
        // Même cadrage que la photo principale, simplement agrandi.
        const style = getComputedStyle(mainImg);
        big.style.objectFit = style.objectFit;
        big.style.objectPosition = style.objectPosition;
        big.style.width = `${r.width * ZOOM}px`;
        big.style.height = `${r.height * ZOOM}px`;
        pane.append(big);
        pane.style.width = `${r.width}px`;
        pane.style.height = `${r.height}px`;
        mainBox.append(lens);
        mainBox.parentElement.append(pane);
      }
      const size = r.width / ZOOM;
      const x = clamp(e.clientX - r.left - size / 2, 0, r.width - size);
      const y = clamp(e.clientY - r.top - size / 2, 0, r.height - size);
      Object.assign(lens.style, { width: `${size}px`, height: `${size}px`, left: `${x}px`, top: `${y}px` });
      pane.firstChild.style.transform = `translate(${-x * ZOOM}px, ${-y * ZOOM}px)`;
    };
    mainBox.addEventListener('mouseenter', moveZoom);
    mainBox.addEventListener('mousemove', moveZoom);
    mainBox.addEventListener('mouseleave', hideZoom);
    mainBox.classList.toggle('is-zoomable', wide.matches);
    wide.addEventListener('change', () => { hideZoom(); mainBox.classList.toggle('is-zoomable', wide.matches); });
    mainBox.addEventListener('click', () => {
      if (wide.matches) return;
      const box = document.createElement('div');
      box.className = 'lightbox';
      const img = document.createElement('img');
      img.src = $('#main-image', root).src;
      img.alt = product.name;
      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'lightbox__close';
      close.setAttribute('aria-label', t('Fermer'));
      close.textContent = '×';
      box.append(img, close);
      box.addEventListener('click', (e) => { if (e.target !== img) box.remove(); });
      document.body.append(box);
    });

    const qtyInput = $('#qty', root);
    const readQty = () => clamp(parseInt(qtyInput.value, 10) || 1, 1, maxQty(product));

    root.addEventListener('click', (e) => {
      const step = e.target.closest('[data-qty]');
      if (step) {
        qtyInput.value = clamp(readQty() + Number(step.dataset.qty), 1, maxQty(product));
        return;
      }
      const thumb = e.target.closest('.gallery__thumb');
      if (thumb) {
        const main = $('#main-image', root);
        main.src = thumb.dataset.src;
        main.dataset.focus = $('img', thumb).dataset.focus || '';
        applyFocus(main.parentElement);
        $$('.gallery__thumb', root).forEach((t) => t.classList.toggle('is-active', t === thumb));
      }
    });
    qtyInput.addEventListener('change', () => { qtyInput.value = readQty(); });

    $('#add-btn', root).addEventListener('click', () => {
      addedToast(addToCart(product, readQty()));
    });
  }

  // ---------- Panier ----------

  async function initCart() {
    const root = $('#cart');

    let products;
    try {
      products = await loadProducts();
    } catch (err) {
      root.innerHTML = `<p class="empty">${escapeHtml(err.message)}</p>`;
      return;
    }
    const byId = new Map(products.map((p) => [p.id, p]));

    let firstRender = true;
    let delivery = 'home';
    const render = () => {
      const stored = getCart();
      // Les produits retirés du catalogue ou épuisés sont retirés du panier, et les quantités
      // sont ramenées au stock disponible ; l'utilisateur en est averti.
      const lines = stored
        .map((l) => ({ ...l, product: byId.get(l.id) }))
        .filter((l) => l.product && l.product.stock !== 0)
        .map((l) => ({ ...l, quantity: Math.min(l.quantity, maxQty(l.product)) }));
      const changed = lines.length !== stored.length || lines.some((l) => l.quantity !== stored.find((s) => s.id === l.id)?.quantity);
      if (changed) {
        saveCart(lines.map(({ id, quantity }) => ({ id, quantity })));
        if (firstRender) toast(t('Votre panier a été ajusté au stock disponible.'));
      }
      firstRender = false;

      if (lines.length === 0) {
        root.innerHTML = `<div class="empty"><p>${t('Votre panier est vide.')}</p><a class="btn btn--primary" href="/">${t('Découvrir la boutique')}</a></div>`;
        return;
      }

      const fee = deliveryFee(delivery);
      const total = lines.reduce((sum, l) => sum + l.product.price * l.quantity, 0) + fee;
      const count = lines.reduce((n, l) => n + l.quantity, 0);
      const demoNotice = config.paymentsEnabled
        ? ''
        : '<div class="notice"><strong>Mode démonstration :</strong> Stripe n\'est pas encore configuré, le paiement sera simulé. Suivez le fichier README.md pour l\'activer.</div>';

      root.innerHTML = `
        ${demoNotice}
        <div class="cart-layout">
          <div class="cart-list">
            ${lines.map(({ product: p, quantity }) => `
              <div class="cart-item" data-id="${escapeHtml(p.id)}">
                <a class="cart-item__img" href="${productUrl(p)}"><img src="${escapeHtml(p.images[0])}" alt="${escapeHtml(p.name)}"${focusAttr(p, p.images[0])}></a>
                <div>
                  <h3 class="cart-item__name"><a href="${productUrl(p)}">${escapeHtml(p.name)}</a></h3>
                  <p class="cart-item__unit">${t('{x} l\'unité', { x: formatPrice(p.price) })}</p>
                  <div class="qty" aria-label="${t('Quantité')}">
                    <button type="button" data-qty="-1" aria-label="${t('Diminuer')}">−</button>
                    <input type="number" min="1" max="${maxQty(p)}" value="${quantity}" data-qty-input inputmode="numeric">
                    <button type="button" data-qty="1" aria-label="${t('Augmenter')}">+</button>
                  </div>
                </div>
                <div class="cart-item__right">
                  <span class="price">${formatPrice(p.price * quantity)}</span>
                  <button type="button" class="link-danger" data-remove>${t('Retirer')}</button>
                </div>
              </div>`).join('')}
          </div>
          <aside class="summary">
            <h2>${t('Récapitulatif')}</h2>
            <div class="summary__row"><span>${t('Articles')}</span><span>${count}</span></div>
            <fieldset class="delivery">
              <legend>${t('Mode de livraison')}</legend>
              <label><input type="radio" name="delivery" value="relay"${delivery === 'relay' ? ' checked' : ''}> ${t('Point relais Mondial Relay ({x})', { x: formatPrice(config.relayFee || 0) })}</label>
              <label><input type="radio" name="delivery" value="home"${delivery === 'home' ? ' checked' : ''}> ${t('Livraison à domicile ({x})', { x: formatPrice(config.shippingFee || 0) })}</label>
              <label><input type="radio" name="delivery" value="pickup"${delivery === 'pickup' ? ' checked' : ''}> ${escapeHtml(t('Remise en main propre à {x} (gratuite)', { x: config.pickupCity || '' }))}</label>
            </fieldset>
            <div class="summary__row"><span>${t('Livraison')}</span><span>${fee ? formatPrice(fee) : t('Gratuite')}</span></div>
            <div class="summary__row summary__row--total"><span>${t('Total')}</span><span>${formatPrice(total)}</span></div>
            <button type="button" class="btn btn--primary btn--lg btn--block" id="checkout-btn">${t('Payer {x}', { x: formatPrice(total) })}</button>
            <p class="summary__note">${t('Paiement sécurisé par carte bancaire ou PayPal, via Stripe.')}</p>
          </aside>
        </div>`;
      applyFocus(root);
    };
    render();

    root.addEventListener('click', (e) => {
      const checkoutBtn = e.target.closest('#checkout-btn');
      if (checkoutBtn) {
        checkout(checkoutBtn);
        return;
      }
      const item = e.target.closest('.cart-item');
      if (!item) return;
      const id = item.dataset.id;
      const step = e.target.closest('[data-qty]');
      if (step) {
        const input = $('[data-qty-input]', item);
        setQuantity(byId.get(id), (parseInt(input.value, 10) || 1) + Number(step.dataset.qty));
        render();
      } else if (e.target.closest('[data-remove]')) {
        removeFromCart(id);
        render();
      }
    });

    root.addEventListener('change', (e) => {
      if (e.target.name === 'delivery') {
        delivery = e.target.value;
        render();
        return;
      }
      const input = e.target.closest('[data-qty-input]');
      if (!input) return;
      setQuantity(byId.get(input.closest('.cart-item').dataset.id), parseInt(input.value, 10) || 1);
      render();
    });

    async function checkout(btn) {
      const items = getCart();
      const label = btn.textContent;
      btn.disabled = true;
      btn.textContent = t('Redirection vers le paiement…');

      try {
        const res = await fetch('/api/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items, delivery, lang: window.i18n.lang }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(serverError(data.error || 'Le paiement est indisponible pour le moment.'));

        if (data.demo) {
          const lines = items.map((l) => {
            const p = byId.get(l.id);
            return { name: p.name, quantity: l.quantity, amount: p.price * l.quantity };
          });
          if (delivery !== 'pickup') lines.push({ name: t(DELIVERY_NAMES[delivery]), quantity: 1, amount: deliveryFee(delivery) });
          const total = lines.reduce((sum, l) => sum + l.amount, 0);
          localStorage.setItem(LAST_ORDER_KEY, JSON.stringify({ items: lines, total }));
        }
        location.href = data.url;
      } catch (err) {
        toast(err.message);
        btn.disabled = false;
        btn.textContent = label;
      }
    }
  }

  // ---------- Livraison ----------

  const DELIVERY_NAMES = { home: 'Livraison à domicile', relay: 'Point relais Mondial Relay' };
  const deliveryFee = (mode) => ({ home: config.shippingFee, relay: config.relayFee })[mode] || 0;

  // ---------- Confirmation ----------

  async function initSuccess() {
    const root = $('#order');
    const params = new URLSearchParams(location.search);

    // Le panier n'est vidé qu'une fois une commande passée (démonstration avec récapitulatif, ou
    // retour de Stripe avec un identifiant de session) : arriver ici sans commande ne doit pas le perdre.
    if (params.get('demo')) {
      let order = null;
      try {
        order = JSON.parse(localStorage.getItem(LAST_ORDER_KEY));
      } catch {
        // Pas de récapitulatif disponible.
      }
      localStorage.removeItem(LAST_ORDER_KEY);
      if (order) clearCart();
      root.innerHTML = `
        <div class="notice"><strong>Mode démonstration :</strong> aucun paiement réel n'a été effectué.</div>
        ${order ? orderLines(order.items, order.total) : ''}`;
      return;
    }

    const sessionId = params.get('session_id');
    if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId || '')) return;
    // Stripe ne renvoie ici qu'après validation du paiement : la commande est passée,
    // même si le récapitulatif ci-dessous ne peut pas être chargé.
    clearCart();
    try {
      const res = await fetch(`/api/order/${encodeURIComponent(sessionId)}`);
      if (!res.ok) return;
      const order = await res.json();
      const pending = order.status !== 'paid' && order.status !== 'no_payment_required';
      if (pending) {
        $('#status-title').textContent = t('Commande enregistrée');
        $('#status-text').textContent = t('Votre paiement est en cours de confirmation par votre banque. Vous recevrez un e-mail dès qu’il sera validé.');
      }
      const items = (order.shippingAmount
        ? [...order.items, { name: DELIVERY_NAMES[order.delivery], quantity: 1, amount: order.shippingAmount }]
        : order.items).map((l) => ({ ...l, name: t(l.name || '') }));
      root.innerHTML = `
        ${order.delivery === 'pickup' ? `<p>${t('Remise en main propre à Perpignan :')} <a class="btn btn--primary" href="/rendez-vous.html?order=${encodeURIComponent(sessionId)}">${t('choisissez votre créneau de rendez-vous')}</a></p>` : ''}
        ${order.email ? `<p>${t('Un reçu a été envoyé à')} <strong>${escapeHtml(order.email)}</strong>.</p>` : ''}
        ${orderLines(items, order.total)}`;
    } catch {
      // Le récapitulatif est facultatif.
    }
  }

  // ---------- Démarrage ----------

  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-add]');
    if (!btn) return;
    try {
      const product = (await loadProducts()).find((p) => p.id === btn.dataset.add);
      if (product) addedToast(addToCart(product, 1));
    } catch (err) {
      toast(err.message);
    }
  });

  // Affiche le texte des conditions de vente (titres « ## », listes « - », liens [texte](url)).
  async function initLegalText() {
    const box = document.getElementById('legal-text');
    const date = document.getElementById('legal-date');
    try {
      const res = await fetch('/api/pages/conditions-de-vente');
      if (!res.ok) throw new Error();
      const page = await res.json();
      const addInline = (el, text) => {
        const re = /\[([^\]]+)\]\(((?:\/|https:\/\/)[^)\s]+)\)/g;
        let last = 0;
        for (const m of text.matchAll(re)) {
          el.append(text.slice(last, m.index));
          const a = document.createElement('a');
          a.textContent = m[1];
          a.href = m[2];
          if (m[2].startsWith('http')) { a.target = '_blank'; a.rel = 'noopener'; }
          el.append(a);
          last = m.index + m[0].length;
        }
        el.append(text.slice(last));
      };
      const nodes = [];
      let ul = null;
      for (const block of page.text.split(/\n\s*\n/)) {
        const lines = t(block.trim()).split('\n');
        if (lines[0].startsWith('- ')) {
          ul = document.createElement('ul');
          for (const line of lines) { const li = document.createElement('li'); addInline(li, line.replace(/^-\s*/, '')); ul.append(li); }
          nodes.push(ul);
        } else if (lines[0].startsWith('## ')) {
          const h = document.createElement('h2');
          addInline(h, lines[0].slice(3));
          nodes.push(h);
          if (lines.length > 1) { const p = document.createElement('p'); addInline(p, lines.slice(1).join(' ')); nodes.push(p); }
        } else {
          const p = document.createElement('p');
          addInline(p, lines.join(' '));
          nodes.push(p);
        }
      }
      box.replaceChildren(...nodes);
      date.textContent = t('Dernière mise à jour : {x}', { x: new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(new Date(page.updatedAt)) });
    } catch {
      box.textContent = t('Impossible de charger les conditions de vente. Réessayez dans un instant.');
    }
  }

  async function initRdv() {
    const $id = (id) => document.getElementById(id);
    const dayFmt = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
    const label = (iso) => dayFmt.format(new Date(`${iso}T12:00:00Z`));
    const TEXTS = {
      retrait: {
        intro: 'Pour la remise en main propre de votre commande à Perpignan : choisissez un jour puis un créneau. Nous vous confirmons le lieu précis par e-mail.',
        phone: 'Téléphone (facultatif)', note: 'Numéro de commande ou précision (facultatif)',
        done: 'Nous vous écrirons pour préciser le lieu.',
      },
      telephone: {
        intro: 'Une question sur la boutique, un bijou, une commande ? Choisissez un créneau : nous vous appelons au numéro indiqué.',
        phone: 'Numéro où vous rappeler', note: 'Votre question en quelques mots (facultatif)',
        done: 'Nous vous appellerons au numéro indiqué.',
      },
    };
    // Avec un numéro de commande (lien de la page de confirmation) : remise en main propre. Sinon : rendez-vous téléphonique.
    const order = new URLSearchParams(location.search).get('order') || '';
    const type = /^cs_(test|live)_[A-Za-z0-9]+$/.test(order) ? 'retrait' : 'telephone';
    $id('rdv-title').textContent = t(type === 'retrait' ? 'Remise en main propre : choisissez votre créneau' : 'Rendez-vous téléphonique');
    const hour = (time) => (window.i18n.lang === 'fr' ? time.replace(':', 'h') : time);
    const when = (date, time) => t('{d} à {h}', { d: label(date), h: hour(time) });
    let chosen = { date: null, time: null };

    async function load() {
      chosen = { date: null, time: null };
      const texts = TEXTS[type];
      $id('rdv-intro').textContent = t(texts.intro);
      $id('r-phone-label').textContent = t(texts.phone);
      $id('r-phone').required = type === 'telephone';
      $id('r-note-label').textContent = t(texts.note);
      $id('rdv-form').hidden = true;
      $id('rdv-picker').hidden = true;
      $id('rdv-none').hidden = true;
      $id('rdv-loading').hidden = false;
      $id('rdv-loading').textContent = t('Chargement des créneaux…');
      let data;
      try {
        data = await (await fetch(`/api/rdv/slots?type=${type}`)).json();
      } catch {
        $id('rdv-loading').textContent = t('Impossible de charger les créneaux. Réessayez dans un instant.');
        return;
      }
      $id('rdv-loading').hidden = true;
      if (data.calendlyUrl) {
        // Appel téléphonique géré sur Calendly : simple lien (aucun script externe chargé sur la boutique).
        const link = Object.assign(document.createElement('a'), { className: 'btn btn--primary', href: data.calendlyUrl, target: '_blank', rel: 'noopener', textContent: t('Choisir un créneau (Calendly)') });
        const box = $id('rdv-none');
        box.replaceChildren(Object.assign(document.createElement('p'), { textContent: t('La réservation se fait sur Calendly : vous choisissez un créneau et vous recevez une confirmation par e-mail.') }), link);
        box.hidden = false;
        return;
      }
      if (!data.days.length) { $id('rdv-none').hidden = false; return; }
      $id('rdv-picker').hidden = false;
      $id('rdv-times').replaceChildren(Object.assign(document.createElement('p'), { className: 'muted', textContent: t("Sélectionnez d'abord un jour.") }));
      const daysEl = $id('rdv-days');
      daysEl.replaceChildren(...data.days.map((d) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'rdv-btn';
        b.textContent = label(d.date);
        b.addEventListener('click', () => {
          chosen = { date: d.date, time: null };
          daysEl.querySelectorAll('.rdv-btn').forEach((x) => x.classList.toggle('is-selected', x === b));
          $id('rdv-form').hidden = true;
          const timesEl = $id('rdv-times');
          timesEl.replaceChildren(...d.slots.map((time) => {
            const tb = document.createElement('button');
            tb.type = 'button';
            tb.className = 'rdv-btn';
            tb.textContent = hour(time);
            tb.addEventListener('click', () => {
              chosen.time = time;
              timesEl.querySelectorAll('.rdv-btn').forEach((x) => x.classList.toggle('is-selected', x === tb));
              $id('rdv-chosen').textContent = when(chosen.date, time);
              $id('rdv-form').hidden = false;
            });
            return tb;
          }));
        });
        return b;
      }));
    }

    $id('rdv-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      const errorEl = $id('rdv-error');
      errorEl.hidden = true;
      const button = form.querySelector('button[type=submit]');
      button.disabled = true;
      try {
        const res = await fetch('/api/rdv', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...Object.fromEntries(new FormData(form)), type, order, date: chosen.date, time: chosen.time }),
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(t(out.error || 'Réservation impossible, réessayez.'));
        $id('rdv-picker').hidden = true;
        $id('rdv-intro').hidden = true;
        $id('rdv-title').hidden = true;
        const done = $id('rdv-done');
        done.textContent = `${t('Rendez-vous confirmé : {x}.', { x: when(out.date, out.time) })} ${t(TEXTS[type].done)}`;
        done.hidden = false;
      } catch (err) {
        errorEl.textContent = err.message;
        errorEl.hidden = false;
        button.disabled = false;
      }
    });

    load();
  }

  function initContact() {
    const form = document.getElementById('contact-form');
    const errorEl = document.getElementById('contact-error');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errorEl.hidden = true;
      const button = form.querySelector('button[type=submit]');
      button.disabled = true;
      try {
        const res = await fetch('/api/contact', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(Object.fromEntries(new FormData(form))),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(t(data.error || 'Envoi impossible, réessayez.'));
        form.hidden = true;
        document.getElementById('contact-done').hidden = false;
      } catch (err) {
        errorEl.textContent = err.message;
        errorEl.hidden = false;
        button.disabled = false;
      }
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    updateCartBadge();
    await window.i18n.ready;
    await loadConfig();
    const inits = { home: initHome, product: initProduct, cart: initCart, success: initSuccess, contact: initContact, legalcgv: initLegalText, rdv: initRdv };
    const init = inits[document.body.dataset.page];
    if (init) init();
  });
})();
