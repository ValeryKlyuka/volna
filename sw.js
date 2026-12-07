/* Волна v9 — офлайн-каркас + офлайн-аудио с Range. API не кэшируется. */
const SHELL_CACHE = 'volna-shell-v9';
const AUDIO_CACHE = 'volna-audio-v1';
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/icon.svg', '/icon-maskable.svg'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL_CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('volna-shell-') && k !== SHELL_CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function handleAudio(req){
  const cache = await caches.open(AUDIO_CACHE);
  const hit = await cache.match(req.url);
  if (hit){
    const range = req.headers.get('range');
    if (range && hit.status === 200 && hit.type !== 'opaque'){
      const buf = await hit.arrayBuffer();
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      let start = m && m[1] ? parseInt(m[1],10) : 0;
      let end = m && m[2] ? parseInt(m[2],10) : buf.byteLength - 1;
      if (!m || (!m[1] && !m[2])){ start = 0; end = buf.byteLength - 1; }
      start = Math.min(start, buf.byteLength - 1);
      end = Math.min(end, buf.byteLength - 1);
      const slice = buf.slice(start, end + 1);
      return new Response(slice, { status:206, headers:{
        'Content-Type': hit.headers.get('content-type') || 'audio/mpeg',
        'Content-Range': 'bytes ' + start + '-' + end + '/' + buf.byteLength,
        'Content-Length': String(slice.byteLength),
        'Accept-Ranges': 'bytes'
      }});
    }
    return hit;
  }
  try { return await fetch(req); }
  catch(err){ return new Response('', { status:504, statusText:'offline' }); }
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.pathname.startsWith('/api/')) return;

  if (req.destination === 'audio' || (url.hostname.endsWith('archive.org') && url.pathname.startsWith('/download/'))){
    e.respondWith(handleAudio(req));
    return;
  }

  if (req.mode === 'navigate'){
    e.respondWith(
      fetch(req).then(r => {
        const cp = r.clone();
        caches.open(SHELL_CACHE).then(c => c.put('/index.html', cp));
        return r;
      }).catch(() => caches.match('/index.html'))
    );
    return;
  }

  if (url.origin === self.location.origin){
    e.respondWith(
      caches.match(req).then(hit => hit || fetch(req).then(r => {
        if (r && r.ok){
          const cp = r.clone();
          caches.open(SHELL_CACHE).then(c => c.put(req, cp));
        }
        return r;
      }))
    );
  }
});