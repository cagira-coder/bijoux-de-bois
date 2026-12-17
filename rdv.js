// Prise de rendez-vous (remise en main propre) : réglages et réservations en fichiers JSON.
// Toutes les heures sont des heures de Paris, quel que soit le fuseau du serveur.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Deux types de rendez-vous : remise en main propre (« retrait ») et rappel téléphonique pour renseignements.
const TYPES = ['retrait', 'telephone'];
const DEFAULTS = {
  retrait: { days: [1, 2, 3, 4, 5], start: '14:00', end: '18:00', duration: 15, noticeHours: 24, horizonDays: 30, closedDates: [] }, // 1 = lundi … 7 = dimanche
  telephone: { calendlyUrl: '', days: [1, 2, 3, 4, 5], start: '10:00', end: '12:00', duration: 15, noticeHours: 4, horizonDays: 30, closedDates: [] },
};

const pad = (n) => String(n).padStart(2, '0');
const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const fromMin = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;

// Date et heure actuelles à Paris, sous forme d'un Date "UTC factice" pour pouvoir faire des calculs simples.
function parisNow() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map((p) => [p.type, p.value]));
  return new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute));
}
const dateKey = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const timeKey = (d) => `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;

module.exports = function createRdv(dataDir) {
  const settingsFile = path.join(dataDir, 'rdv-settings.json');
  const bookingsFile = path.join(dataDir, 'appointments.json');

  const read = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } };
  const write = (file, data) => {
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2));
    fs.renameSync(`${file}.tmp`, file);
  };

  // Ancien format (un seul jeu de réglages) : il valait pour la remise en main propre.
  function stored() {
    const raw = read(settingsFile, {});
    return raw.retrait || raw.telephone ? raw : { retrait: raw };
  }
  const getSettings = (type = 'retrait') => ({ ...DEFAULTS[type], ...(stored()[type] || {}) });

  function saveSettings(type, input) {
    if (!TYPES.includes(type)) return { error: 'Type de rendez-vous inconnu.' };
    const days = [...new Set((Array.isArray(input.days) ? input.days : []).map(Number).filter((d) => d >= 1 && d <= 7))].sort();
    const ok = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v));
    if (!ok(input.start) || !ok(input.end) || toMin(input.start) >= toMin(input.end)) return { error: "Les horaires sont invalides (l'heure de fin doit suivre le début)." };
    const duration = Number(input.duration);
    if (![10, 15, 20, 30, 45, 60].includes(duration)) return { error: 'Durée invalide.' };
    const noticeHours = Math.min(720, Math.max(0, Math.round(Number(input.noticeHours) || 0)));
    const horizonDays = Math.min(120, Math.max(1, Math.round(Number(input.horizonDays) || 30)));
    const closedDates = [...new Set((Array.isArray(input.closedDates) ? input.closedDates : []).map(String).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort();
    // Lien Calendly facultatif (appel téléphonique) : s'il est renseigné, la page y renvoie au lieu du calendrier intégré.
    const calendlyUrl = String(input.calendlyUrl || '').trim();
    if (calendlyUrl && !/^https:\/\/calendly\.com\/[A-Za-z0-9_\-./]+$/.test(calendlyUrl)) return { error: 'Le lien Calendly doit ressembler à https://calendly.com/votre-nom/appel.' };
    const settings = { ...(type === 'telephone' ? { calendlyUrl } : {}), days, start: input.start, end: input.end, duration, noticeHours, horizonDays, closedDates };
    write(settingsFile, { ...stored(), [type]: settings });
    return { settings };
  }

  const bookings = () => read(bookingsFile, []);

  // Créneaux libres des prochains jours : [{ date, slots: ['14:00', …] }]
  function availability(type = 'retrait') {
    const s = getSettings(type);
    const taken = new Set(bookings().map((b) => `${b.date} ${b.time}`));
    const earliest = new Date(parisNow().getTime() + s.noticeHours * 3600_000);
    const earliestKey = `${dateKey(earliest)} ${timeKey(earliest)}`;
    const today = parisNow();
    const days = [];
    for (let i = 0; i <= s.horizonDays; i++) {
      const d = new Date(today.getTime() + i * 86400_000);
      const iso = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
      const key = dateKey(d);
      if (!s.days.includes(iso) || s.closedDates.includes(key)) continue;
      const slots = [];
      for (let m = toMin(s.start); m + s.duration <= toMin(s.end); m += s.duration) {
        const t = fromMin(m);
        if (`${key} ${t}` >= earliestKey && !taken.has(`${key} ${t}`)) slots.push(t);
      }
      if (slots.length) days.push({ date: key, slots });
    }
    return days;
  }

  function book({ type = 'retrait', order, date, time, name, email, phone, note }) {
    if (!TYPES.includes(type)) return { error: 'Type de rendez-vous inconnu.' };
    const day = availability(type).find((d) => d.date === date);
    if (!day || !day.slots.includes(time)) return { error: "Ce créneau n'est plus disponible. Choisissez-en un autre." };
    const booking = {
      id: crypto.randomBytes(6).toString('hex'),
      type,
      order: type === 'retrait' ? String(order || '') : '',
      date, time,
      name: String(name || '').trim().slice(0, 80),
      email: String(email || '').trim().slice(0, 120),
      phone: String(phone || '').trim().slice(0, 30),
      note: String(note || '').trim().slice(0, 500),
      createdAt: new Date().toISOString(),
    };
    if (type === 'retrait' && !/^cs_(test|live)_[A-Za-z0-9]+$/.test(booking.order)) return { error: 'La remise en main propre se réserve depuis la page de confirmation de votre commande.' };
    if (!booking.name) return { error: 'Indiquez votre nom.' };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(booking.email)) return { error: 'Adresse e-mail invalide.' };
    if (type === 'telephone' && !/\d{6,}/.test(booking.phone.replace(/[\s.+()-]/g, ''))) return { error: 'Indiquez le numéro de téléphone où vous rappeler.' };
    write(bookingsFile, [...bookings(), booking]);
    return { booking };
  }

  function upcoming() {
    const now = parisNow();
    const nowKey = `${dateKey(now)} ${timeKey(now)}`;
    return bookings().filter((b) => `${b.date} ${b.time}` >= nowKey).sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  }

  function cancel(id) {
    const list = bookings();
    const next = list.filter((b) => b.id !== id);
    if (next.length === list.length) return false;
    write(bookingsFile, next);
    return true;
  }

  return { TYPES, getSettings, saveSettings, availability, book, upcoming, cancel };
};
