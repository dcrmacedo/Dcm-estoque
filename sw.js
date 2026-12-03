const CACHE_VERSION = 'dcm-estoque-v3';
const CACHE_NAME = CACHE_VERSION;

// Tempo máximo esperando a rede ao abrir o app. Passou disso, abre a versão
// em cache (evita tela branca com sinal fraco, comum em campo/iPhone).
const NAV_TIMEOUT_MS = 4000;

// Domínios que NUNCA devem ser interceptados (dados ao vivo)
const BYPASS_HOSTS = ['supabase.co', 'supabase.in'];

const LOGO_URL = 'https://pfst.cf2.poecdn.net/base/image/fa391d909c82f3cbde6ea0e3f705ed649c544780d640740752e1af9484c576e4?w=222&h=219&pmaid=589441570';

const APP_SHELL = [
  './',
  './index.html',
  './manifest.json'
];

const CDN_ASSETS = [
  LOGO_URL,
  'https://fonts.googleapis.com/css2?family=DM+Sans:wght@300;400;500;600&family=DM+Mono:wght@400;500&display=swap',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2',
  'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js',
  'https://unpkg.com/@zxing/library@0.18.6/umd/index.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.5.28/jspdf.plugin.autotable.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      // cache:'reload' ignora o cache HTTP do navegador e guarda a versão atual
      const same = APP_SHELL.map((url) =>
        fetch(url, { cache: 'reload' })
          .then((r) => (r.ok && !r.redirected) ? cache.put(url, r) : null)
          .catch(() => {})
      );
      const cdn = CDN_ASSETS.map((url) =>
        fetch(url, { mode: 'no-cors' }).then((r) => cache.put(url, r)).catch(() => {})
      );
      return Promise.all([...same, ...cdn]);
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

// Página principal: rede primeiro, mas com tempo limite. Se a rede demorar ou
// falhar, abre a versão em cache (com fallback para ./index.html).
async function responderNavegacao(req) {
  const cache = await caches.open(CACHE_NAME);

  const rede = fetch(req).then((res) => {
    if (res && res.status === 200) cache.put(req, res.clone()).catch(() => {});
    return res;
  });

  let timer;
  const limite = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), NAV_TIMEOUT_MS);
  });
  limite.catch(() => {}); // evita "unhandled rejection" quando a rede vence

  try {
    const res = await Promise.race([rede, limite]);
    clearTimeout(timer);
    return res;
  } catch (e) {
    clearTimeout(timer);
    const emCache =
      (await cache.match(req, { ignoreSearch: true })) ||
      (await cache.match('./index.html')) ||
      (await cache.match('./'));
    if (emCache) return emCache;
    return rede; // sem nada em cache: espera a rede mesmo
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;

  // Só cuidamos de GET — POST/PUT/PATCH/DELETE (ex: gravações no Supabase) passam direto
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (e) { return; }

  // Nunca interceptar chamadas de dados (Supabase)
  if (BYPASS_HOSTS.some((h) => url.hostname.endsWith(h))) return;

  const isNavegacao = req.mode === 'navigate' || req.destination === 'document';
  if (isNavegacao) {
    event.respondWith(responderNavegacao(req));
    return;
  }

  // Demais recursos (libs de terceiros, ícones, manifest): stale-while-revalidate
  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req).then((res) => {
        if (res && (res.status === 200 || res.type === 'opaque')) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
