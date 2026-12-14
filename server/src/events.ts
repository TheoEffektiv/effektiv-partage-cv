import type { FastifyReply } from 'fastify';

/**
 * Diffusion en temps réel (Server-Sent Events). Chaque navigateur ouvert s'abonne à des « canaux » :
 *  - share:<id>        tout ce qui concerne un partage (consultants et clients de ce partage)
 *  - consultant:<id>   le fil personnel d'un consultant
 *  - all-shares        tous les partages (consultants), y compris ceux créés après la connexion
 * Le message dit seulement « quelque chose a changé » : le navigateur recharge les données.
 */

interface Subscriber { reply: FastifyReply; channels: Set<string> }
const subscribers = new Set<Subscriber>();

export function subscribe(reply: FastifyReply, channels: string[]): () => void {
  const sub: Subscriber = { reply, channels: new Set(channels) };
  subscribers.add(sub);
  return () => subscribers.delete(sub);
}

export function publish(channel: string, event: Record<string, unknown>): void {
  const payload = `data: ${JSON.stringify({ channel, ...event })}\n\n`;
  for (const sub of subscribers) {
    if (!sub.channels.has(channel) && !(channel.startsWith('share:') && sub.channels.has('all-shares'))) continue;
    try {
      sub.reply.raw.write(payload);
    } catch {
      subscribers.delete(sub);
    }
  }
}

setInterval(() => {
  for (const sub of subscribers) {
    try {
      sub.reply.raw.write(': ping\n\n');
    } catch {
      subscribers.delete(sub);
    }
  }
}, 25_000).unref();
