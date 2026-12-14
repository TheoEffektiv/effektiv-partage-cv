import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z, ZodError } from 'zod';
import { config, isProd } from './config.js';
import { migrate } from './db.js';
import { consumeMagicLink, getSession, logout, requestLoginLink } from './auth.js';
import { subscribe } from './events.js';
import { consultantRoutes } from './routes/consultant.js';
import { clientRoutes, clientShareIds } from './routes/client.js';
import { startSyncLoop } from './sync.js';

const app = Fastify({ logger: { level: isProd ? 'info' : 'warn' }, trustProxy: true });
await app.register(cookie, { secret: config.COOKIE_SECRET });

app.setErrorHandler((err, _req, reply) => {
  if (err instanceof ZodError) return reply.code(400).send({ error: 'Données invalides' });
  app.log.error(err);
  const status = (err as any).statusCode ?? 500;
  reply.code(status).send({ error: status >= 500 ? 'Une erreur est survenue, réessayez dans un instant.' : (err as Error).message });
});

app.get('/api/health', async () => ({ ok: true }));

// ---------- Connexion par lien magique ----------
const recentRequests = new Map<string, number>();
app.post('/api/auth/request', async (req) => {
  const { email } = z.object({ email: z.string().max(200) }).parse(req.body);
  const key = `${req.ip}|${email.toLowerCase()}`;
  const last = recentRequests.get(key) ?? 0;
  if (Date.now() - last > 30_000) {
    recentRequests.set(key, Date.now());
    await requestLoginLink(email).catch((e) => app.log.error(e));
  }
  return { ok: true };
});

app.post('/api/auth/verify', async (req, reply) => {
  const { token } = z.object({ token: z.string().min(10).max(200) }).parse(req.body);
  const session = await consumeMagicLink(token, reply);
  if (!session) return reply.code(400).send({ error: 'Ce lien a expiré ou a déjà été utilisé. Demandez-en un nouveau.' });
  return { kind: session.kind };
});

app.get('/api/auth/session', async (req) => {
  const s = await getSession(req);
  return s ? { kind: s.kind, name: s.displayName } : { kind: null };
});

app.post('/api/auth/logout', async (req, reply) => {
  await logout(req, reply);
  return { ok: true };
});

// ---------- Temps réel ----------
app.get('/api/events', async (req, reply) => {
  const s = await getSession(req);
  if (!s) return reply.code(401).send({ error: 'Non connecté' });
  const channels =
    s.kind === 'consultant'
      ? [`consultant:${s.subject}`, 'all-shares']
      : (await clientShareIds(s.subject)).map((id) => `share:${id}`);
  reply.hijack();
  reply.raw.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-accel-buffering': 'no' });
  reply.raw.write(': connecté\n\n');
  const unsubscribe = subscribe(reply, channels);
  req.raw.on('close', unsubscribe);
});

await app.register(consultantRoutes);
await app.register(clientRoutes);

// ---------- Interface web ----------
const webDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');
if (existsSync(webDist)) {
  await app.register(fastifyStatic, { root: webDist, wildcard: false });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'Introuvable' });
    return reply.sendFile('index.html');
  });
}

await migrate();
startSyncLoop();
await app.listen({ port: config.PORT, host: '0.0.0.0' });
console.log(`Plateforme démarrée sur le port ${config.PORT}`);
