// クエストカードの背景イラスト（FR-22）をコードだけで生成して img/*.svg に書き出す（外部素材なし）。
// 使い方: app/ で `node tools/make-scenes.mjs`。絵を足したら js/ui.js の SCENES と sw.js の PRECACHE にも足す。
import { writeFileSync, mkdirSync } from 'node:fs';

const W = 480, H = 200;
const f = (n) => Math.round(n * 10) / 10;

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------- 部品 ----------
const vgrad = (id, stops) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${stops.map(([o, c, op = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${op}"/>`).join('')}</linearGradient>`;
const rgrad = (id, stops) => `<radialGradient id="${id}">${stops.map(([o, c, op = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${op}"/>`).join('')}</radialGradient>`;
const sky = (id) => `<rect width="${W}" height="${H}" fill="url(#${id})"/>`;

// 山並み: 複数の正弦波の和。peak=true でとがった峰
function ridge(seed, base, amp, fill, peak = false, freq = 1) {
  const r = rng(seed);
  const ph = [r() * 6, r() * 6, r() * 6];
  const pts = [];
  for (let x = 0; x <= W; x += 6) {
    const u = x / W * Math.PI * 2 * freq;
    let v = 0.55 * Math.sin(u * 1.3 + ph[0]) + 0.3 * Math.sin(u * 3.1 + ph[1]) + 0.15 * Math.sin(u * 7.3 + ph[2]);
    if (peak) v = 1 - Math.abs(v) * 1.6;
    pts.push(`${x},${f(base - amp * v)}`);
  }
  return `<path d="M0,${H} L${pts.join(' L')} L${W},${H} Z" fill="${fill}"/>`;
}
function stars(seed, n, maxY, color = '#fff') {
  const r = rng(seed);
  let s = '';
  for (let i = 0; i < n; i++) s += `<circle cx="${f(r() * W)}" cy="${f(r() * maxY)}" r="${f(0.4 + r() * 1.1)}" fill="${color}" opacity="${f(0.35 + r() * 0.65)}"/>`;
  return s;
}
const sparkle = (x, y, s, c = '#fff', op = 0.9) => `<path d="M${x},${y - s} Q${x},${y} ${x + s},${y} Q${x},${y} ${x},${y + s} Q${x},${y} ${x - s},${y} Q${x},${y} ${x},${y - s} Z" fill="${c}" opacity="${op}"/>`;
const sun = (cx, cy, r, core, glowId) => `<circle cx="${cx}" cy="${cy}" r="${r * 4}" fill="url(#${glowId})"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="${core}"/>`;
function pines(seed, base, n, h, fill, x0 = 0, x1 = W) {
  const r = rng(seed);
  let s = '';
  for (let i = 0; i < n; i++) {
    const x = x0 + r() * (x1 - x0), hh = h * (0.6 + r() * 0.6), w = hh * 0.38, y = base + r() * 8;
    s += `<path d="M${f(x)},${f(y - hh)} L${f(x + w)},${f(y)} L${f(x - w)},${f(y)} Z" fill="${fill}"/>`;
  }
  return s;
}
function clouds(seed, n, maxY, color, op) {
  const r = rng(seed);
  let s = '';
  for (let i = 0; i < n; i++) {
    const x = r() * W, y = 15 + r() * maxY, w = 30 + r() * 50;
    s += `<g fill="${color}" opacity="${op}"><ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(w)}" ry="${f(w * 0.22)}"/><ellipse cx="${f(x - w * 0.3)}" cy="${f(y - w * 0.12)}" rx="${f(w * 0.45)}" ry="${f(w * 0.25)}"/><ellipse cx="${f(x + w * 0.25)}" cy="${f(y - w * 0.15)}" rx="${f(w * 0.5)}" ry="${f(w * 0.28)}"/></g>`;
  }
  return s;
}
function birds(seed, n, x0, y0, color) {
  const r = rng(seed);
  let s = '';
  for (let i = 0; i < n; i++) {
    const x = x0 + r() * 90, y = y0 + r() * 30, w = 4 + r() * 4;
    s += `<path d="M${f(x - w)},${f(y - w * 0.4)} Q${f(x - w / 2)},${f(y - w * 0.6)} ${f(x)},${f(y)} Q${f(x + w / 2)},${f(y - w * 0.6)} ${f(x + w)},${f(y - w * 0.4)}" stroke="${color}" stroke-width="1.3" fill="none"/>`;
  }
  return s;
}
function house(x, base, w, h, body, roof, lit) {
  return `<rect x="${x}" y="${base - h}" width="${w}" height="${h}" fill="${body}"/>`
    + `<path d="M${x - 5},${base - h} L${x + w / 2},${base - h - w * 0.55} L${x + w + 5},${base - h} Z" fill="${roof}"/>`
    + (lit ? `<rect x="${x + w * 0.22}" y="${base - h * 0.7}" width="${w * 0.2}" height="${h * 0.28}" fill="${lit}"/><rect x="${x + w * 0.58}" y="${base - h * 0.7}" width="${w * 0.2}" height="${h * 0.28}" fill="${lit}"/>` : '');
}
function tower(x, base, w, h, fill, lit) {
  let s = `<rect x="${x}" y="${base - h}" width="${w}" height="${h}" fill="${fill}"/>`;
  for (let i = 0; i < 3; i++) s += `<rect x="${f(x + i * w / 2.5)}" y="${base - h - 6}" width="${f(w / 5)}" height="6" fill="${fill}"/>`;
  s += `<path d="M${x - 3},${base - h - 6} L${x + w / 2},${base - h - 30} L${x + w + 3},${base - h - 6} Z" fill="${fill}"/>`;
  if (lit) s += `<rect x="${f(x + w * 0.38)}" y="${f(base - h * 0.75)}" width="${f(w * 0.24)}" height="${f(h * 0.14)}" rx="2" fill="${lit}"/>`;
  return s;
}
const blur = (id, sd) => `<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${sd}"/></filter>`;
const svg = (defs, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice"><defs>${defs}</defs>${body}</svg>\n`;

// ---------- 13 シーン ----------
const scenes = {
  // 運動: 夜明けの山
  'fit-dawn': svg(
    vgrad('s', [[0, '#1d2b64'], [0.45, '#7b4b94'], [0.75, '#f0866a'], [1, '#ffd38a']]) + rgrad('g', [[0, '#fff3c4', 0.9], [0.3, '#ffcf7a', 0.45], [1, '#ffb066', 0]]),
    sky('s') + stars(3, 30, 60) + sun(360, 100, 16, '#fff2c7', 'g')
    + ridge(11, 135, 28, '#8a4f7d', true, 1.2) + ridge(12, 150, 22, '#5e3566', true, 1.6) + ridge(13, 168, 16, '#3b2350', false, 2) + ridge(14, 185, 10, '#24152f', false, 2.5)),
  // 運動: 朝の海辺
  'fit-sea': svg(
    vgrad('s', [[0, '#2c3e7a'], [0.5, '#c96f8c'], [0.85, '#ffb38a'], [1, '#ffe0a3']]) + vgrad('w', [[0, '#ffb38a'], [0.4, '#7a5a8c'], [1, '#2c2f5a']]) + rgrad('g', [[0, '#fff6d6', 1], [0.25, '#ffd28a', 0.55], [1, '#ff9f70', 0]]),
    sky('s') + clouds(5, 4, 60, '#ffd6c2', 0.35) + sun(330, 124, 18, '#fff4d1', 'g')
    + `<rect y="124" width="${W}" height="76" fill="url(#w)"/>`
    + Array.from({ length: 9 }, (_, i) => `<rect x="${f(330 - 26 + (i % 3) * 6 - i * 1.5)}" y="${130 + i * 7}" width="${f(52 - i * 4 + (i % 2) * 10)}" height="2" rx="1" fill="#fff1c9" opacity="${f(0.8 - i * 0.07)}"/>`).join('')
    + `<path d="M0,${H} L0,176 Q120,166 220,182 T${W},170 L${W},${H} Z" fill="#2a1d3a"/>` + birds(6, 4, 120, 50, '#3b2a4a')),
  // 運動: 森の小道と光
  'fit-forest': svg(
    vgrad('s', [[0, '#0f3b3a'], [0.55, '#3f8f6b'], [1, '#c9e8a2']]) + vgrad('ray', [[0, '#fffbe0', 0.45], [1, '#fffbe0', 0]]),
    sky('s') + ['300', '340', '385'].map((x, i) => `<path d="M${x},0 L${+x + 30},0 L${+x - 40 + i * 20},${H} L${+x - 90 + i * 20},${H} Z" fill="url(#ray)" opacity="${0.7 - i * 0.15}"/>`).join('')
    + ridge(21, 150, 15, '#2f6b52') + pines(22, 150, 26, 70, '#21503e') + pines(23, 175, 22, 85, '#163a2d') + ridge(24, 192, 6, '#0d241c')),
  // 勉強: 星空と魔法の塔
  'stu-stars': svg(
    vgrad('s', [[0, '#090b26'], [0.6, '#1b2357'], [1, '#3a3f86']]) + rgrad('m', [[0, '#fffbe6', 0.8], [1, '#fffbe6', 0]]),
    sky('s') + stars(31, 110, 150) + `<circle cx="380" cy="48" r="50" fill="url(#m)" opacity="0.5"/><circle cx="380" cy="48" r="16" fill="#fff6d2"/><circle cx="388" cy="43" r="14" fill="#141a45"/>`
    + sparkle(300, 30, 5) + sparkle(440, 95, 4) + ridge(32, 165, 14, '#1a1c45') + tower(405, 168, 22, 70, '#0e0f2a', '#ffd36b') + ridge(33, 182, 8, '#0c0d22')),
  // 勉強: 夕暮れの塔の街
  'stu-tower': svg(
    vgrad('s', [[0, '#2b1e5c'], [0.5, '#8a3f7c'], [0.85, '#f08a5d'], [1, '#ffc685']]) + rgrad('g', [[0, '#ffe5a8', 0.9], [1, '#ff9b5e', 0]]),
    sky('s') + clouds(41, 5, 70, '#ffb3a0', 0.3) + sun(300, 150, 14, '#ffe9b0', 'g') + birds(42, 5, 330, 40, '#2b1838')
    + ridge(43, 160, 10, '#5a2a5e') + tower(350, 175, 26, 90, '#2a1638', '#ffd36b') + tower(395, 175, 18, 60, '#2a1638', '#ffd36b')
    + house(430, 175, 30, 30, '#2a1638', '#2a1638', '#ffcf6b') + house(310, 175, 26, 24, '#2a1638', '#2a1638', '#ffcf6b') + `<rect y="175" width="${W}" height="25" fill="#1a0e24"/>`),
  // 勉強: 天の川
  'stu-milkyway': svg(
    vgrad('s', [[0, '#05061a'], [1, '#1c1640']]) + blur('b', 14) + blur('b2', 6),
    sky('s') + `<ellipse cx="330" cy="90" rx="220" ry="32" fill="#9f8cff" opacity="0.28" transform="rotate(-24 330 90)" filter="url(#b)"/><ellipse cx="340" cy="85" rx="150" ry="12" fill="#ffe7f6" opacity="0.35" transform="rotate(-24 340 85)" filter="url(#b2)"/>`
    + stars(51, 180, 170) + sparkle(390, 60, 6, '#fff') + sparkle(270, 120, 4, '#cfe0ff') + ridge(52, 170, 26, '#0d0b22', true, 1.4) + ridge(53, 188, 8, '#07061a')),
  // 家事: 陽だまりのコテージ
  'hom-cottage': svg(
    vgrad('s', [[0, '#ffb98a'], [0.6, '#ffd9a6'], [1, '#fff1cc']]) + rgrad('g', [[0, '#fffbe8', 1], [1, '#ffe2a6', 0]]),
    sky('s') + sun(420, 50, 18, '#fffaf0', 'g') + clouds(61, 3, 50, '#ffffff', 0.5)
    + ridge(62, 150, 14, '#b9c98a') + ridge(63, 168, 12, '#8fb26a') + house(340, 165, 52, 38, '#f3e2c7', '#b5563f', '#ffd86b')
    + `<rect x="368" y="146" width="10" height="19" fill="#7a4a35"/><circle cx="430" cy="140" r="20" fill="#5f8f4a"/><rect x="427" y="150" width="6" height="18" fill="#6b4a32"/>` + ridge(64, 188, 6, '#6b9452')),
  // 家事: 春の丘
  'hom-hills': svg(
    vgrad('s', [[0, '#5aa9e6'], [0.7, '#a9dcf5'], [1, '#e6f7ff']]),
    sky('s') + clouds(71, 6, 70, '#ffffff', 0.85)
    + ridge(72, 140, 14, '#9ccf7a', false, 0.8) + ridge(73, 160, 14, '#78b85c', false, 1.1) + ridge(74, 182, 10, '#5a9c47', false, 1.4)
    + (() => { const r = rng(75); let s = ''; for (let i = 0; i < 50; i++) { const c = ['#ffd6e8', '#fff3a6', '#ffffff', '#ffb3c7'][i % 4]; s += `<circle cx="${f(220 + r() * 260)}" cy="${f(165 + r() * 32)}" r="${f(1.2 + r() * 1.6)}" fill="${c}"/>`; } return s; })()),
  // 家事: 夕焼けの村
  'hom-village': svg(
    vgrad('s', [[0, '#3a2a6b'], [0.45, '#d4677a'], [0.8, '#ffa66b'], [1, '#ffd08a']]),
    sky('s') + stars(81, 12, 40) + clouds(82, 3, 50, '#ffc2a0', 0.35) + ridge(83, 150, 12, '#7a3f5c')
    + house(290, 178, 34, 30, '#3b2140', '#2c1730', '#ffc85e') + house(335, 178, 40, 40, '#3b2140', '#2c1730', '#ffc85e') + house(385, 178, 30, 26, '#3b2140', '#2c1730', '#ffc85e') + house(425, 178, 38, 34, '#3b2140', '#2c1730', '#ffc85e')
    + `<rect y="178" width="${W}" height="22" fill="#24122a"/>`),
  // レア: オーロラの湖
  'rare-aurora': svg(
    vgrad('s', [[0, '#050a1f'], [1, '#0e1f3a']]) + vgrad('a', [[0, '#b388ff', 0], [0.4, '#7cf2c4', 0.75], [1, '#3ad49a', 0]]) + blur('b', 9),
    sky('s') + stars(91, 90, 120)
    + `<g filter="url(#b)"><path d="M-40,70 C60,40 160,80 240,40 S400,20 520,60 L520,110 C420,80 330,110 250,92 S80,100 -40,105 Z" fill="url(#a)"/><path d="M60,25 C160,50 260,5 360,30 S470,20 520,35 L520,62 C440,50 360,72 280,52 S140,50 60,45 Z" fill="#c792ff" opacity="0.4"/></g>`
    + ridge(92, 138, 26, '#1b2f52', true, 1.5) + `<rect y="140" width="${W}" height="60" fill="#0c1a33"/>`
    + `<g opacity="0.35" filter="url(#b)"><path d="M-40,150 C80,160 200,146 300,158 S440,150 520,160 L520,172 L-40,170 Z" fill="#7cf2c4"/></g>` + sparkle(400, 40, 5, '#e8fff6')),
  // レア: 星雲と結晶
  'rare-nebula': svg(
    vgrad('s', [[0, '#120626'], [1, '#2a0f45']]) + blur('b', 18),
    sky('s') + `<g filter="url(#b)"><circle cx="340" cy="80" r="60" fill="#b14dff" opacity="0.5"/><circle cx="400" cy="120" r="50" fill="#ff5fa2" opacity="0.4"/><circle cx="300" cy="130" r="45" fill="#4d7dff" opacity="0.45"/></g>`
    + stars(101, 120, H) + sparkle(360, 95, 14, '#fff6ff') + sparkle(300, 55, 6, '#ffd6f5') + sparkle(430, 60, 8, '#d6e4ff') + sparkle(410, 160, 5, '#fff') + sparkle(250, 150, 4, '#fff')),
  // ボス: 紅い月と竜
  'boss-dragon': svg(
    vgrad('s', [[0, '#1a0508'], [0.6, '#5a0f1a'], [1, '#a32a1f']]) + rgrad('g', [[0, '#ff9a6b', 0.8], [1, '#ff3b2f', 0]]),
    sky('s') + stars(111, 30, 80, '#ffd0c0') + `<circle cx="370" cy="70" r="120" fill="url(#g)" opacity="0.55"/><circle cx="370" cy="70" r="38" fill="#ff7a52"/>`
    // 竜のシルエット（月の前を飛ぶ）
    + `<g fill="#14030a" transform="translate(370 74) scale(1.05)"><path d="M-70,8 C-40,0 -20,4 0,0 C20,-4 34,-10 46,-20 L60,-24 L52,-14 C58,-12 62,-8 64,-4 L54,-6 C46,0 30,8 10,10 C-10,14 -40,16 -70,8 Z"/><path d="M-10,2 C-20,-30 -50,-58 -86,-66 C-70,-52 -66,-44 -64,-34 C-74,-38 -84,-36 -92,-30 C-76,-24 -64,-16 -56,-8 C-44,-6 -26,-2 -10,2 Z"/><path d="M6,0 C14,-26 34,-52 62,-64 C54,-50 52,-42 52,-34 C58,-38 66,-38 74,-34 C62,-28 50,-18 40,-8 Z"/><path d="M-70,8 C-90,6 -104,14 -118,26 C-104,22 -92,22 -82,24 L-90,32 C-78,26 -70,20 -62,14 Z"/></g>`
    + ridge(112, 165, 18, '#2a070c', true, 1.3) + tower(300, 178, 20, 50, '#14030a') + tower(325, 178, 14, 34, '#14030a') + `<rect y="176" width="${W}" height="24" fill="#0e0205"/>`),
  // ボス: 火山の主
  'boss-volcano': svg(
    vgrad('s', [[0, '#120608'], [0.55, '#3d0d10'], [1, '#7a1d12']]) + vgrad('l', [[0, '#ffd36b'], [1, '#ff4a1f']]) + rgrad('g', [[0, '#ff8a3d', 0.85], [1, '#ff3b1f', 0]]) + blur('b', 8),
    sky('s') + `<circle cx="370" cy="78" r="80" fill="url(#g)" opacity="0.6"/>`
    + `<g filter="url(#b)" opacity="0.6"><ellipse cx="365" cy="40" rx="40" ry="26" fill="#5a2a2a"/><ellipse cx="390" cy="20" rx="50" ry="22" fill="#4a2020"/></g>`
    + `<path d="M250,${H} L345,82 L395,82 L480,${H} Z" fill="#1c0709"/><path d="M345,82 L395,82 L388,92 L376,120 L368,96 L356,130 L352,94 Z" fill="url(#l)"/>`
    + (() => { const r = rng(121); let s = ''; for (let i = 0; i < 26; i++) s += `<circle cx="${f(330 + r() * 90)}" cy="${f(10 + r() * 80)}" r="${f(0.8 + r() * 1.6)}" fill="#ffb15e" opacity="${f(0.4 + r() * 0.6)}"/>`; return s; })()
    + ridge(122, 182, 10, '#100305')),
};

const out = new URL('../img/', import.meta.url);
mkdirSync(out, { recursive: true });
for (const [name, body] of Object.entries(scenes)) {
  writeFileSync(new URL(name + '.svg', out), body);
  console.log(`${name}.svg ${body.length} bytes`);
}
