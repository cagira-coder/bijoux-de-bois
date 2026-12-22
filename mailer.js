'use strict';

// Alertes par e-mail à la boutique (nouvelle commande, message, rendez-vous).
// Réglé par le fichier .env du serveur : SMTP_USER, SMTP_PASS (et facultativement NOTIFY_TO, SMTP_HOST, SMTP_PORT).
// Sans SMTP_USER / SMTP_PASS, rien n'est envoyé et le site fonctionne comme avant.
// Un échec d'envoi est seulement consigné : il ne bloque jamais une commande ni un formulaire.

const nodemailer = require('nodemailer');

module.exports = function createMailer(env = process.env) {
  const user = (env.SMTP_USER || '').trim();
  const pass = (env.SMTP_PASS || '').replace(/\s+/g, ''); // Google affiche le mot de passe d'application par groupes de 4
  const to = (env.NOTIFY_TO || user).trim();
  if (!user || !pass || !to) return { enabled: false, notify: async () => false };

  const port = Number(env.SMTP_PORT) || 465;
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST || 'smtp.gmail.com',
    port,
    secure: port === 465,
    auth: { user, pass },
  });
  const oneLine = (s) => String(s || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 150);

  // Renvoie true si le message est parti.
  async function notify({ subject, text, replyTo }) {
    try {
      await transport.sendMail({
        from: `"Boutique Bijoux" <${user}>`,
        to,
        subject: oneLine(subject),
        text,
        ...(replyTo ? { replyTo } : {}),
      });
      return true;
    } catch (err) {
      console.error('E-mail non envoyé :', err.message);
      return false;
    }
  }
  return { enabled: true, notify };
};
