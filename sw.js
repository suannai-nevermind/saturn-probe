// 手写的 Service Worker：缓存密文和静态文件。BUILD 和 FILES 由 scripts/encrypt.ts 填入。
const BUILD = "5a564165e6";
const FILES = ["assets/index-BGncoL1i.js","assets/index-CqU9oV_c.css","bg-01.0d909161f011e6de.enc","bg-02.dbe2e0111c38a882.enc","bg-03.593110788d63081c.enc","bg-04.5025bd0e4afb8210.enc","bg-05.6491b8e5a1d7bd69.enc","bg-06.6ba16a9010f4b8b0.enc","bg-07.158ebb97f41a2212.enc","bg-08.33e39d8f7bb9f2e1.enc","bg-09.7250649da6bb2a0b.enc","bg-10.eefa716919ba41ba.enc","bg-11.a7f9ad84187c4cc1.enc","bg-12.1c93fd2cc2b59b7f.enc","bg-13.ecdb2b27bd1b60b3.enc","content.2c11a85f6a6fd58b.enc","img-01.847691b6a35b684e.enc","img-02.7dc6c81dcf49e878.enc","img-03.4d76a03fd6f458ca.enc","img-04.2a74f26bf7b00da7.enc","img-05.8f0baef3053f8579.enc","img-06.dcb716db9b9af8bb.enc","img-07.1bc2bed9ee8b6b75.enc","img-08.14532f7a900da036.enc","img-09.73b52d5c1f75dbc4.enc","img-10.10c3dbc3c1dc7d29.enc","img-11.0c77fe2ba4157856.enc","index.html","snd-01.f6a2532e236c4f2f.enc","snd-02.6b531ef3969f6caa.enc","snd-03.f15b382f70521214.enc","snd-04.fda90813997d43b3.enc","snd-05.b17ae69feaf7b95a.enc","snd-06.95de81e35ed97ceb.enc","snd-07.08f12539e839f365.enc","snd-08.cb68853eb7d9b4ab.enc","snd-09.d193431a39a0d521.enc","snd-10.051ec5d5e0d50a04.enc","snd-11.66e9a42a20e69b71.enc","snd-12.751444c0fdab4f31.enc"];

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
