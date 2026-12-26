// Answers /transfer-zip/<id> with the zip a transfer page is making (lib/transfer/zipDownload.ts),
// so the browser saves it like any other download. Caches nothing and touches no other address.
const jobs = new Map();

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('message', (e) => {
  // 'ping' only keeps the worker awake.
  if (!e.data || !e.data.id) return;
  jobs.set(e.data.id, { ...e.data, port: e.ports[0] });
  e.ports[0].postMessage('ready');
});

self.addEventListener('fetch', (e) => {
  const id = new URL(e.request.url).pathname.split('/').pop();
  const job = jobs.get(id);
  if (!job) return;
  jobs.delete(id);
  job.port.postMessage('started');
  e.respondWith(
    new Response(job.stream, {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Length': String(job.size),
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(job.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
      },
    }),
  );
});
