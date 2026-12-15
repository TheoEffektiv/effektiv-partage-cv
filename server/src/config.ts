import { z } from 'zod';

const schema = z.object({
  PUBLIC_URL: z.string().url().default('http://localhost:3000'),
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().min(1),
  JARVI_API_KEY: z.string().default(''),
  JARVI_API_URL: z.string().url().default('https://functions.prod.jarvi.tech/v1/public-api'),
  SYNC_INTERVAL_SECONDS: z.coerce.number().min(30).default(120),
  // false : les retours clients restent en file d'attente sans être écrits dans Jarvi (tests)
  JARVI_WRITE_ENABLED: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  // Type d'interaction Jarvi quand le client valide (ou veut rencontrer) un profil : peut déclencher une automatisation de statut.
  JARVI_HISTORY_SUBTYPE_VALIDATED: z.string().default('Présentation Client'),
  // Type d'interaction pour tous les autres retours (refus, note, commentaire) : ne doit déclencher aucun changement de statut.
  JARVI_HISTORY_SUBTYPE_OTHER: z.string().default('Autres'),
  // Toutes les FULL_REFRESH_MINUTES, les fiches de chaque projet partagé sont relues même sans changement de statut.
  FULL_REFRESH_MINUTES: z.coerce.number().min(10).default(60),
  // true : un projet en stand-by coupe l'accès du client, comme un projet archivé. false (pour l'instant) : il reste visible.
  STANDBY_CLOSES_SHARE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  // Heure (Paris) du récapitulatif quotidien envoyé à chaque consultant.
  DIGEST_HOUR: z.coerce.number().min(0).max(23).default(8),
  // true : les emails aux clients partent de l'adresse du consultant (nécessite l'autorisation du domaine chez le service d'envoi).
  // false : ils partent de MAIL_FROM au nom du consultant, et les réponses vont au consultant.
  MAIL_SEND_AS_CONSULTANT: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  CONSULTANT_EMAIL_DOMAIN: z.string().default('effektiv.fr'),
  // jarvi : les emails partent par Jarvi, depuis la boîte mail du consultant (ou de recrutement@ pour les emails techniques).
  // smtp : par un service d'envoi (SMTP_*). Sans l'un ni l'autre, les emails sont seulement écrits dans le journal.
  MAIL_TRANSPORT: z.enum(['jarvi', 'smtp']).default('jarvi'),
  // Utilisateur Jarvi qui envoie les emails techniques (liens de connexion, récapitulatif quotidien).
  JARVI_GENERIC_SENDER_EMAIL: z.string().default('recrutement@effektiv.fr'),
  SMTP_HOST: z.string().default(''),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().default(''),
  SMTP_PASSWORD: z.string().default(''),
  MAIL_FROM: z.string().default('Effektiv Recrutement <recrutement@effektiv.fr>'),
  COOKIE_SECRET: z.string().default('dev-secret-change-me-dev-secret-change-me'),
  NODE_ENV: z.string().default('development'),
});

export const config = schema.parse(process.env);
export const isProd = config.NODE_ENV === 'production';
export const publicUrl = config.PUBLIC_URL.replace(/\/$/, '');
