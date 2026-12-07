/**
 * Волна — счётчик слушателей онлайн.
 *
 * Хранит «присутствие» в Upstash Redis: sorted set, где score — время
 * последнего сигнала от устройства. Слушатель считается онлайн 5 минут.
 * Без переменных окружения возвращает { configured:false } — клиент
 * показывает только это устройство и не выдумывает цифры.
 *
 * Vercel → Project → Settings → Environment Variables:
 *   UPSTASH_REDIS_REST_URL   = https://xxx.upstash.io
 *   UPSTASH_REDIS_REST_TOKEN = xxxxxxxx
 * Бесплатная база создаётся на upstash.com за пару минут (см. README).
 */
const KEY = 'volna:listeners';
const TTL_MS = 300000;

function redisCreds() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) return null;
  return { url: url.replace(/\/+$/, ''), token };
}

async function pipeline(creds, commands) {
  const r = await fetch(creds.url + '/pipeline', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + creds.token,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(commands)
  });
  if (!r.ok) throw new Error('redis ' + r.status);
  return r.json();
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');

  if (req.method === 'OPTIONS') return res.status(204).end();

  const creds = redisCreds();
  if (!creds) return res.status(200).json({ configured: false, count: null });

  const now = Date.now();
  const cutoff = now - TTL_MS;

  try {
    if (req.method === 'POST') {
      let body = req.body;
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch (e) { body = {}; }
      }
      const id = String((body && body.id) || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
      if (!id) return res.status(400).json({ configured: true, error: 'bad id' });

      const out = await pipeline(creds, [
        ['ZADD', KEY, now, id],
        ['ZREMRANGEBYSCORE', KEY, '-inf', cutoff],
        ['ZCARD', KEY],
        ['PEXPIRE', KEY, 86400000]
      ]);
      const count = Number(out && out[2] && out[2].result) || 0;
      return res.status(200).json({ configured: true, count });
    }

    if (req.method === 'GET') {
      const out = await pipeline(creds, [
        ['ZREMRANGEBYSCORE', KEY, '-inf', cutoff],
        ['ZCARD', KEY]
      ]);
      const count = Number(out && out[1] && out[1].result) || 0;
      return res.status(200).json({ configured: true, count });
    }

    return res.status(405).json({ configured: true, error: 'method' });
  } catch (e) {
    return res.status(200).json({ configured: true, count: null, error: 'unavailable' });
  }
}