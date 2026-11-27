// 랭크 엠블럼 SVG 생성기 — tierSvg('골드', 120) 처럼 쓰면 SVG 문자열이 나옴
const PAL = {
  '배치': { hi: '#e3e6ee', base: '#9a9eb0', lo: '#5a5e70', ink: '#2c2f3d', glow: '#cfd3e0' },
  '브론즈': { hi: '#ffd2a6', base: '#c9783e', lo: '#6b3514', ink: '#4a220a', glow: '#ffb27a' },
  '실버': { hi: '#ffffff', base: '#b9c3d3', lo: '#5f6a7d', ink: '#3a4354', glow: '#e6edf7' },
  '골드': { hi: '#fff3a8', base: '#f5b81c', lo: '#9a5c00', ink: '#6b3e00', glow: '#ffe066' },
  '플래티넘': { hi: '#d9fff6', base: '#2fd1b4', lo: '#0b6e5f', ink: '#064a40', glow: '#8ff5e0' },
  '다이아': { hi: '#e4eeff', base: '#5d8dff', lo: '#2236a0', ink: '#141f66', glow: '#a9c4ff' },
  '마스터': { hi: '#f6e3ff', base: '#a64dff', lo: '#43108a', ink: '#260650', glow: '#e3a8ff' },
};
const LEVEL = { '배치': 0, '브론즈': 1, '실버': 2, '골드': 3, '플래티넘': 4, '다이아': 5, '마스터': 6 };
let uid = 0;
function tierSvg(tier, size = 120, opt = {}) {
  const key = tier.startsWith('배치') ? '배치' : tier;
  const c = PAL[key], lv = LEVEL[key], id = 'e' + (++uid);
  const g = (n) => `${id}${n}`;
  const shield = 'M60 10 L102 25 C104 60 96 92 60 114 C24 92 16 60 18 25 Z';
  const inner = 'M60 20 L93 32 C94 61 88 85 60 103 C32 85 26 61 27 32 Z';
  const parts = [];
  parts.push(`<defs>
    <linearGradient id="${g('rim')}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c.hi}"/><stop offset=".45" stop-color="${c.base}"/><stop offset="1" stop-color="${c.lo}"/></linearGradient>
    <linearGradient id="${g('face')}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.base}"/><stop offset="1" stop-color="${c.lo}"/></linearGradient>
    <linearGradient id="${g('mark')}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="${c.hi}"/><stop offset="1" stop-color="${c.glow}"/></linearGradient>
    <linearGradient id="${g('gold')}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3a8"/><stop offset=".5" stop-color="#f5b81c"/><stop offset="1" stop-color="#a86400"/></linearGradient>
    <radialGradient id="${g('halo')}" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${c.glow}" stop-opacity=".55"/><stop offset="1" stop-color="${c.glow}" stop-opacity="0"/></radialGradient>
    <clipPath id="${g('clip')}"><path d="${inner}"/></clipPath>
  </defs>`);
  if (lv >= 3) parts.push(`<circle cx="60" cy="62" r="${46 + lv * 4}" fill="url(#${g('halo')})"/>`);
  if (lv >= 6) { // 마스터: 뒤로 퍼지는 황금 빛살
    let rays = '';
    for (let i = 0; i < 16; i++) {
      const a = i * Math.PI / 8, w = 0.11, R = i % 2 ? 54 : 66;
      const p = (ang, r) => (60 + Math.cos(ang) * r).toFixed(1) + ',' + (62 + Math.sin(ang) * r).toFixed(1);
      rays += `<polygon points="${p(a - w, 20)} ${p(a, R)} ${p(a + w, 20)}" fill="url(#${g('gold')})" opacity="${i % 2 ? .55 : .85}"/>`;
    }
    parts.push(rays);
  }
  // 날개 (플래티넘·다이아)
  if (lv >= 4) {
    const wing = (flip) => {
      const n = lv >= 6 ? 5 : 4;
      const feathers = Array.from({ length: n }, (_, i) => {
        const y = (lv >= 6 ? 26 : 34) + i * 13, len = (lv >= 6 ? 42 : 34) - i * 5;
        const fill = lv >= 6 && i % 2 === 0 ? `url(#${g('gold')})` : `url(#${g('rim')})`;
        return `<path d="M24 ${y} C${24 - len * .55} ${y - 8} ${24 - len} ${y - 2} ${24 - len - 4} ${y + 4} C${24 - len * .6} ${y + 6} ${24 - len * .3} ${y + 10} 26 ${y + 12} Z" fill="${fill}" stroke="${c.ink}" stroke-width="1.6" stroke-linejoin="round"/>`;
      }).join('');
      return `<g${flip ? ' transform="translate(120,0) scale(-1,1)"' : ''}>${feathers}</g>`;
    };
    parts.push(wing(false), wing(true));
  }
  // 월계수 (골드): 방패 아래쪽 양옆을 감싸 올라감
  if (lv === 3) {
    const leaves = (flip) => {
      let out = `<path d="M60 112 Q22 108 14 60" fill="none" stroke="#7a4600" stroke-width="2.4" stroke-linecap="round"/>`;
      for (let i = 0; i < 7; i++) {
        const deg = 100 + i * 15, a = deg * Math.PI / 180, r = 48;
        const x = 60 + Math.cos(a) * r, y = 62 + Math.sin(a) * r;
        out += `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="4.6" ry="9.5" transform="rotate(${deg + 30} ${x.toFixed(1)} ${y.toFixed(1)})" fill="url(#${g('gold')})" stroke="#7a4600" stroke-width="1.2"/>`;
      }
      return `<g${flip ? ' transform="translate(120,0) scale(-1,1)"' : ''}>${out}</g>`;
    };
    parts.push(leaves(false), leaves(true));
  }
  // 방패: 테두리 → 면 → 가운데 능선으로 입체감 → 광택
  parts.push(`<path d="${shield}" fill="url(#${g(lv >= 6 ? 'gold' : 'rim')})" stroke="${c.ink}" stroke-width="2.5" stroke-linejoin="round"/>`);
  parts.push(`<path d="${inner}" fill="url(#${g('face')})"/>`);
  parts.push(`<g clip-path="url(#${g('clip')})"><path d="M60 20 L60 104 L20 104 L20 20 Z" fill="#ffffff" opacity=".10"/><ellipse cx="44" cy="30" rx="30" ry="12" transform="rotate(-18 44 30)" fill="#ffffff" opacity=".28"/></g>`);
  parts.push(`<path d="${inner}" fill="none" stroke="${c.hi}" stroke-opacity=".7" stroke-width="1.4"/>`);
  // 가운데 문양
  const chevron = (y) => `<path d="M38 ${y} L60 ${y + 14} L82 ${y} L82 ${y + 9} L60 ${y + 23} L38 ${y + 9} Z" fill="url(#${g('mark')})" stroke="${c.ink}" stroke-width="2" stroke-linejoin="round"/>`;
  const star = (cx, cy, r) => { let p = []; for (let i = 0; i < 10; i++) { const rr = i % 2 ? r * .45 : r, a = -Math.PI / 2 + i * Math.PI / 5; p.push((cx + Math.cos(a) * rr).toFixed(1) + ',' + (cy + Math.sin(a) * rr).toFixed(1)); } return `<polygon points="${p.join(' ')}" fill="url(#${g('mark')})" stroke="${c.ink}" stroke-width="2" stroke-linejoin="round"/>`; };
  if (lv === 0) parts.push(`<text x="60" y="78" text-anchor="middle" font-family="ui-rounded, 'SF Pro Rounded', system-ui, sans-serif" font-size="44" font-weight="900" fill="${c.ink}" opacity=".85">?</text>`);
  if (lv === 1) parts.push(chevron(50));
  if (lv === 2) parts.push(chevron(40), chevron(60));
  if (lv === 3) parts.push(star(60, 62, 24));
  if (lv === 4) parts.push(star(60, 64, 22), star(42, 40, 7), star(78, 40, 7));
  if (lv === 5) {
    // 다각형 보석
    parts.push(`<g stroke="${c.ink}" stroke-width="1.8" stroke-linejoin="round">
      <polygon points="38,50 47,38 73,38 82,50 60,88" fill="#cfe0ff"/>
      <polygon points="38,50 47,38 53,50" fill="#ffffff"/>
      <polygon points="53,50 60,38 67,50" fill="#e9f1ff"/>
      <polygon points="67,50 73,38 82,50" fill="#a9c4ff"/>
      <polygon points="38,50 53,50 60,88" fill="#bcd2ff"/>
      <polygon points="53,50 67,50 60,88" fill="#ffffff"/>
      <polygon points="67,50 82,50 60,88" fill="#7ea3ff"/>
      <polyline points="47,38 53,50 60,38 67,50 73,38" fill="none"/>
    </g>`);
  }
  if (lv === 6) {
    parts.push(`<path d="M60 30 Q65 57 88 62 Q65 67 60 94 Q55 67 32 62 Q55 57 60 30 Z" fill="url(#${g('mark')})" stroke="${c.ink}" stroke-width="2" stroke-linejoin="round"/>
      <polygon points="60,50 70,62 60,74 50,62" fill="#c77dff" stroke="${c.ink}" stroke-width="1.8" stroke-linejoin="round"/>
      <polygon points="60,50 70,62 60,62" fill="#f3ddff"/><polygon points="50,62 60,62 60,74" fill="#7a2fd0"/>`);
  }
  // 왕관 (다이아)
  if (lv === 6) parts.push(`<path d="M32 15 L28 -8 L44 4 L60 -16 L76 4 L92 -8 L88 15 Z" fill="url(#${g('gold')})" stroke="#7a4600" stroke-width="2" stroke-linejoin="round"/><path d="M32 15 L88 15 L87 10 L33 10 Z" fill="#a86400" opacity=".5"/><polygon points="60,-2 65,4 60,10 55,4" fill="#c77dff" stroke="#7a4600" stroke-width="1.2"/><circle cx="44" cy="8" r="2.6" fill="#ff5a7a" stroke="#7a4600" stroke-width="1"/><circle cx="76" cy="8" r="2.6" fill="#ff5a7a" stroke="#7a4600" stroke-width="1"/><circle cx="28" cy="-8" r="2.4" fill="#fff3a8"/><circle cx="92" cy="-8" r="2.4" fill="#fff3a8"/><circle cx="60" cy="-16" r="2.8" fill="#fff3a8"/>`);
  if (lv === 5) parts.push(`<path d="M38 14 L36 -4 L48 6 L60 -10 L72 6 L84 -4 L82 14 Z" fill="url(#${g('gold')})" stroke="#7a4600" stroke-width="2" stroke-linejoin="round"/><circle cx="60" cy="5" r="3.2" fill="#ff5a7a" stroke="#7a4600" stroke-width="1.2"/><circle cx="47" cy="9" r="2.2" fill="#5df0c8" stroke="#7a4600" stroke-width="1"/><circle cx="73" cy="9" r="2.2" fill="#5df0c8" stroke="#7a4600" stroke-width="1"/>`);
  // 반짝임 (골드 이상)
  const spark = (x, y, s) => `<path d="M${x} ${y - s} Q${x + s * .18} ${y - s * .18} ${x + s} ${y} Q${x + s * .18} ${y + s * .18} ${x} ${y + s} Q${x - s * .18} ${y + s * .18} ${x - s} ${y} Q${x - s * .18} ${y - s * .18} ${x} ${y - s} Z" fill="#ffffff"/>`;
  if (lv >= 3) parts.push(spark(88, 26, 6));
  if (lv >= 4) parts.push(spark(30, 92, 4.5));
  if (lv >= 5) parts.push(spark(98, 74, 5), spark(22, 30, 3.5));
  if (lv >= 6) parts.push(spark(104, 40, 4), spark(14, 70, 5), spark(84, 104, 3.5));
  // 리본 (opt.ribbon 이 있으면 등급 이름)
  if (opt.ribbon) {
    parts.push(`<path d="M14 104 L106 104 L112 112 L106 120 L14 120 L8 112 Z" fill="url(#${g('rim')})" stroke="${c.ink}" stroke-width="2" stroke-linejoin="round"/>
      <text x="60" y="116.5" text-anchor="middle" font-family="'Apple SD Gothic Neo','Noto Sans KR',system-ui,sans-serif" font-size="11.5" font-weight="900" fill="${c.ink}">${opt.ribbon}</text>`);
  }
  const top = lv === 6 ? -20 : lv === 5 ? -14 : 0, h = (opt.ribbon ? 124 : 118) - top;
  const left = lv >= 6 ? -26 : -8, w = 120 - 2 * left;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${left} ${top} ${w} ${h}" width="${(size * w / 136).toFixed(0)}" height="${(size * h / 136).toFixed(0)}">${parts.join('')}</svg>`;
}
if (typeof module !== 'undefined' && module.exports) module.exports = { tierSvg, PAL, LEVEL };
if (typeof window !== 'undefined') { window.tierSvg = tierSvg; window.TIER_LEVEL = LEVEL; }
