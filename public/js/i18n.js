/* Langues de la boutique. Le français est la langue d'origine ; les autres sont lues dans /i18n/<code>.json,
   où chaque phrase française sert de clé. Un texte sans traduction reste en français. */
(() => {
  'use strict';

  const LANGS = { fr: 'Français', es: 'Español', ca: 'Català', en: 'English', de: 'Deutsch', it: 'Italiano' };
  const LOCALES = { fr: 'fr-FR', es: 'es-ES', ca: 'ca-ES', en: 'en-GB', de: 'de-DE', it: 'it-IT' };
  const KEY = 'boutique-lang';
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

  function addSelector() {
    const nav = document.querySelector('.nav');
    if (!nav) return;
    const select = document.createElement('select');
    select.className = 'lang';
    select.setAttribute('aria-label', t('Langue'));
    for (const [code, name] of Object.entries(LANGS)) select.add(new Option(name, code, false, code === lang));
    select.addEventListener('change', () => {
      remember(select.value);
      const url = new URL(location.href);
      url.searchParams.delete('lang');
      // Sans stockage local, le choix passe par l'adresse.
      try { if (localStorage.getItem(KEY) !== select.value) url.searchParams.set('lang', select.value); } catch { url.searchParams.set('lang', select.value); }
      location.replace(url);
    });
    nav.append(select);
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
