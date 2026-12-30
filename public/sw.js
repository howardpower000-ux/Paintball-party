// 혼자 연습을 '홈 화면 앱'으로 쓸 때 파일을 이 기기에 저장해 두는 일꾼(서비스 워커).
//  - 인터넷이 되면 늘 새 파일을 받아 씀(고친 게임이 바로 보이게). 받은 것은 저장해 둠.
//  - 인터넷이 안 되거나 너무 느리면(4초) 저장해 둔 파일로 켬 → 비행기 모드에서도 혼자 연습 가능.
//  - 웹(GitHub Pages)에 올렸을 때만 practice.js가 이 파일을 등록함. node server.js로 여는 게임에는 안 걸림.
//  - 게임 파일을 새로 만들면 아래 FILES에 이름을 더해 주세요(안 더해도 인터넷이 될 때는 그냥 받아 씀).
//    ../server.js는 혼자 연습의 게임 서버(localserver.js가 이 기기 안에서 돌림)라서 같이 저장해요.
const CACHE = 'paint-practice-1';
const FILES = [
  'practice.html', 'practice.js', 'localserver.js', '../server.js', 'play.html', 'gate.html', 'gate.js', 'gate-config.js',
  'game.js', 'gunskins.js', 'avatar.js', 'geocache.js', 'mapdeco.js', 'roofdeco.js', 'sitedeco.js', 'schooldeco.js', 'kmladeco.js', 'kmlakit.js', 'kmlachung.js', 'kmladasan.js', 'kmla-view.webp', 'minjokdeco.js', 'minjok.bin', 'minjok-ground.webp', 'minjok-view.webp', 'sfx.js', 'bgm.js', 'bgm-songs.js', 'bgm-game.js', 'emblems.js', 'maps.json', 'snipebrain.js', 'snipenet.js', 'snipemap.js', 'flagbrain.js', 'flagnet.js', 'flagfight.js', 'sitebrain.js', 'sitenet.js', 'riflenet.js', 'vendor/three.module.min.js',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-192.png', 'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png', 'icons/favicon-64.png',
];
const WAIT_MS = 4000;
const scope = self.registration.scope; // 예: https://howardpower000-ux.github.io/Paintball-party/public/
const KEYS = new Set(FILES.map((f) => new URL(f, scope).href));
const keyOf = (url) => { const u = new URL(url); return u.origin + u.pathname; }; // ?v=…, ?t=…, ?next=… 는 떼고 저장

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(FILES.map((f) => {
    const url = new URL(f, scope).href;
    return fetch(url, { cache: 'reload' }).then((r) => { if (r.ok) return c.put(url, r); }).catch(() => { /* 다음에 받을 때 저장 */ });
  }))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('paint-practice-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const key = keyOf(req.url);
  if (!KEYS.has(key)) return; // 목록에 없는 것은 손대지 않음
  const net = fetch(req).then((r) => {
    if (r.ok && r.status === 200 && r.type === 'basic') { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); }
    return r;
  });
  e.waitUntil(net.catch(() => {})); // 늦게 와도 저장은 마저 함
  e.respondWith((async () => {
    const saved = await caches.match(key);
    if (!saved) return net; // 아직 저장한 게 없음: 인터넷으로만
    let timer;
    const late = new Promise((res) => { timer = setTimeout(() => res(saved), WAIT_MS); });
    try { return await Promise.race([net, late]); }
    catch (err) { return saved; } // 인터넷 안 됨
    finally { clearTimeout(timer); }
  })());
});
