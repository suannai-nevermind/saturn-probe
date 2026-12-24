// 手写的 Service Worker：缓存密文和静态文件。BUILD 和 FILES 由 scripts/encrypt.ts 填入。
const BUILD = "5e701b4e5a";
const FILES = ["assets/index-CJbjhxPb.js","assets/index-rVQExVIG.css","content.0baa0e76a61a7cdf.enc","img-01.c2e6181a549f3a38.enc","img-02.c3161716bb4486e4.enc","img-03.5528ebf2f32269b3.enc","img-04.d9745417b7a83349.enc","img-05.8f0baef3053f8579.enc","img-06.6b35fe65cdfae159.enc","img-07.e9e9741ca51cc912.enc","img-08.e001b115a293f546.enc","img-09.b43e1ebe6e7c141a.enc","img-10.15b6af1d4bdf247c.enc","img-11.194f7b8355bdca11.enc","img-12.7d8eb010c228d5a3.enc","index.html"];

// 彩排版和正式版同在一个域名下，所以缓存名里带上路径。
const PREFIX = `saturn|${self.registration.scope}|`;
const CACHE = PREFIX + BUILD;

async function download(cache, file) {
  if (await cache.match(file)) return;
  // 名字带哈希的文件内容不会变，旧版本缓存里有就直接拿来用。
  const old = file.endsWith('.html') ? undefined : await caches.match(file);
  const res = old ?? (await fetch(file, { cache: file.endsWith('.html') ? 'reload' : 'default' }));
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  // Wi-Fi 登录页会对任何地址返回 HTML：不能把它当成密文存下来。
  const html = (res.headers.get('content-type') ?? '').includes('text/html');
  if (html !== file.endsWith('.html')) throw new Error(`${file}: unexpected type`);
  // CDN 可能还在发旧的 index.html：那就算安装失败，下次再试。
  if (file === 'index.html' && !(await res.clone().text()).includes(BUILD)) throw new Error('stale index.html');
  await cache.put(file, res);
}

async function install() {
  const cache = await caches.open(CACHE);
  const queue = [...FILES];
  const worker = async () => {
    for (let file = queue.shift(); file; file = queue.shift()) {
      await download(cache, file).catch(() => download(cache, file));
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
}

// 全部文件下载完才算安装好；之后等页面在安全时刻发来 'activate'。
self.addEventListener('install', (e) => e.waitUntil(install()));
self.addEventListener('message', (e) => {
  if (e.data === 'activate') self.skipWaiting();
});

self.addEventListener('activate', (e) =>
  e.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  ),
);

/** version.json 每次先问网络（最多等 3 秒），没有网络时用上一次的。 */
async function version() {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch('version.json', { cache: 'no-store', signal: AbortSignal.timeout(3000) });
    if (res.ok) await cache.put('version.json', res.clone());
    return res;
  } catch (e) {
    return (await cache.match('version.json')) ?? Promise.reject(e);
  }
}

async function cached(file, request) {
  const cache = await caches.open(CACHE);
  return (await cache.match(file)) ?? fetch(request);
}

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  const file = new URL(request.url).pathname.slice(new URL(self.registration.scope).pathname.length);
  if (request.mode === 'navigate') {
    if (file === '' || file === 'index.html') e.respondWith(cached('index.html', request));
  } else if (file === 'version.json') {
    e.respondWith(version());
  } else if (FILES.includes(file)) {
    e.respondWith(cached(file, request));
  }
});
