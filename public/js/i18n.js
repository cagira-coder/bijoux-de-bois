/* Langues de la boutique. Le français est la langue d'origine ; les autres sont lues dans /i18n/<code>.json,
   où chaque phrase française sert de clé. Un texte sans traduction reste en français. */
(() => {
  'use strict';

  const LANGS = { fr: 'Français', es: 'Español', ca: 'Català', en: 'English', de: 'Deutsch', it: 'Italiano' };
  const LOCALES = { fr: 'fr-FR', es: 'es-ES', ca: 'ca-ES', en: 'en-GB', de: 'de-DE', it: 'it-IT' };
  const KEY = 'boutique-lang';
  const FLAGS = { fr: 'fr', es: 'es', ca: 'ca', en: 'gb', de: 'de', it: 'it' };
  const known = (code) => Object.prototype.hasOwnProperty.call(LANGS, code);

  // Choix : ?lang=xx, sinon le choix déjà fait, sinon la langue du navigateur.
  let stored = null;
  try { stored = localStorage.getItem(KEY); } catch { /* stockage bloqué */ }
  const asked = new URLSearchParams(location.search).get('lang');
  const browser = (navigator.languages || [navigator.language]).map((l) => String(l).slice(0, 2).toLowerCase()).find(known);
  const lang = [asked, stored, browser, 'fr'].find((l) => l && known(l));
  const remember = (code) => { try { localStorage.setItem(KEY, code); } catch { /* stockage bloqué */ } };
  if (asked === lang) remember(lang);

  let dict = {};
  const norm = (s) => String(s).trim().replace(/\s+/g, ' ');
  function t(source, vars) {
    let out = dict[norm(source)] ?? String(source);
    for (const [k, v] of Object.entries(vars || {})) out = out.replace(`{${k}}`, () => v);
    return out;
  }

  // Traduit les textes déjà présents dans la page HTML.
  function translatePage() {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.nodeValue;
      const found = dict[norm(text)];
      if (found) node.nodeValue = text.match(/^\s*/)[0] + found + text.match(/\s*$/)[0];
    }
    document.querySelectorAll('[aria-label], [placeholder], meta[name="description"]').forEach((el) => {
      for (const name of ['aria-label', 'placeholder', 'content']) {
        if (el.hasAttribute(name)) el.setAttribute(name, t(el.getAttribute(name)));
      }
    });
    document.title = t(document.title);
    // Les textes juridiques traduits sont informatifs : le français fait foi.
    if (['legal', 'legalcgv'].includes(document.body.dataset.page)) {
      const note = document.createElement('p');
      note.className = 'maj';
      note.textContent = t('Traduction fournie à titre informatif : en cas de différence, la version française fait foi.');
      document.querySelector('.legal h1')?.after(note);
    }
  }

  // Menu des langues avec drapeaux (une liste déroulante classique n'affiche pas d'images).
  function addSelector() {
    const nav = document.querySelector('.nav');
    if (!nav) return;
    const flag = (code) => Object.assign(document.createElement('img'), { src: `/images/flags/${FLAGS[code]}.svg`, alt: '', width: 24, height: 16, className: 'lang__flag' });
    const box = document.createElement('div');
    box.className = 'lang';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'lang__btn';
    button.setAttribute('aria-haspopup', 'listbox');
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-label', `${t('Langue')} : ${LANGS[lang]}`);
    const name = Object.assign(document.createElement('span'), { className: 'lang__name', textContent: LANGS[lang] });
    button.append(flag(lang), name, Object.assign(document.createElement('span'), { className: 'lang__caret', textContent: '▾' }));
    const list = document.createElement('ul');
    list.className = 'lang__list';
    list.hidden = true;
    list.setAttribute('role', 'listbox');
    for (const [code, label] of Object.entries(LANGS)) {
      const item = document.createElement('li');
      const option = document.createElement('button');
      option.type = 'button';
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', String(code === lang));
      option.dataset.lang = code;
      option.append(flag(code), document.createTextNode(label));
      item.append(option);
      list.append(item);
    }
    const close = () => { list.hidden = true; button.setAttribute('aria-expanded', 'false'); };
    button.addEventListener('click', () => {
      list.hidden = !list.hidden;
      button.setAttribute('aria-expanded', String(!list.hidden));
    });
    document.addEventListener('click', (e) => { if (!box.contains(e.target)) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { close(); button.focus(); } });
    list.addEventListener('click', (e) => {
      const option = e.target.closest('[data-lang]');
      if (!option) return;
      const code = option.dataset.lang;
      remember(code);
      const url = new URL(location.href);
      url.searchParams.delete('lang');
      // Sans stockage local, le choix passe par l'adresse.
      try { if (localStorage.getItem(KEY) !== code) url.searchParams.set('lang', code); } catch { url.searchParams.set('lang', code); }
      location.replace(url);
    });
    box.append(button, list);
    nav.append(box);
  }

  const ready = (async () => {
    if (lang !== 'fr') {
      try {
        const res = await fetch(`/i18n/${lang}.json`);
        if (res.ok) {
          dict = await res.json();
          document.documentElement.lang = lang;
          translatePage();
        }
      } catch { /* la page reste en français */ }
    }
    addSelector();
  })();

  window.i18n = { lang, locale: LOCALES[lang], t, ready };
})();
