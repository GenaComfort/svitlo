'use strict';
// Світло: клієнт. Дані беремо з /api/state (кожні 15 с) та /api/finance (за PIN-кодом квартири).
const $ = id => document.getElementById(id), dlg = $('dlg');
const S = { view: 'home', per: 'month', apt: null, st: null, at: 0, fin: null, finS: 'idle', err: 0, pinErr: 0, auth: true, list: [], lpin: '' };
try { S.apt = localStorage.getItem('apt') || null; } catch (_) {}

const P = { sys: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4"/>', bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/>', cal: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/><path d="M8 14h.01M12 14h.01M16 14h.01"/>', cc: '<rect x="3" y="5" width="15" height="15" rx="3"/><path d="M8 3v4M13 3v4M3 10h15"/><circle cx="17" cy="17" r="4.5"/><path d="M17 15v2l1.2 1"/>', meter: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M7 10h10M7 14h4"/>', pylon: '<path d="M12 3l-5 18M12 3l5 18M8.5 9h7M7.5 14h9M9 9l6 5M15 9l-6 5M9 3h6"/>', gen: '<rect x="3" y="7" width="18" height="11" rx="2.5"/><path d="M12 9.5l-2.5 3.5h4L11 16.5M6 18v2M18 18v2"/>', chart: '<path d="M5 20V11M12 20V5M19 20v-7"/>', stats: '<path d="M5 20V11M12 20V5M19 20v-7"/>', home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>', all: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M10 21v-5h4v5"/>', fin: '<rect x="3" y="6" width="18" height="14" rx="3"/><path d="M3 10h18"/><circle cx="16.5" cy="14.5" r="1"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', drop: '<path d="M12 3c3 4 6 7 6 11a6 6 0 0 1-12 0c0-4 3-7 6-11z"/>', chev: '<path d="M9 6l6 6-6 6"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', users: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.5 3-6 6-6s6 2.5 6 6M16 11a3 3 0 0 0 0-6M17 14c2.5.5 4 2.5 4 6"/>' };
const I = (n, s = 18) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n]}</svg>`;
const TN = { home: 'Моя квартира', all: 'Усі квартири', sys: 'Енергія', stats: 'Статистика', fin: 'Фінанси' };
const NM = { city: 'Міська мережа', gen: 'Генератор', off: 'Світла немає', unknown: 'Немає даних' };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = n => { n = Math.round(+n) || 0; return (n < 0 ? '−' : '') + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); };
const f1 = n => (+n || 0).toFixed(1).replace('.', ',');
const f2 = n => (+n || 0).toFixed(2).replace('.', ',');
const fk = n => (+n >= 100 ? nf(n) : f1(n));

// ---------- час ----------
const nowTs = () => (S.st ? S.st.now.ts + (Date.now() - S.at) : Date.now());
const nowH = () => (S.st ? Math.min(23.99, S.st.now.hour + (Date.now() - S.at) / 36e5) : 0);
const hm = ts => new Intl.DateTimeFormat('uk-UA', { timeZone: S.st ? S.st.now.tz : 'Europe/Kyiv', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ts);
const t2 = x => { const h = Math.floor(x), i = Math.round((x - h) * 60); return String(h).padStart(2, '0') + ':' + String(i).padStart(2, '0'); };
const dur = min => { min = Math.max(0, Math.round(min)); const h = Math.floor(min / 60), m = min % 60; return h ? (m ? `${h} год ${m} хв` : `${h} год`) : `${m} хв`; };
const du = hrs => dur(hrs * 60);
function agoTxt() {
  if (!S.st) return S.err ? 'немає зв’язку' : 'завантаження…';
  if (!S.st.updated) return 'немає даних від датчиків';
  const m = Math.floor((nowTs() - S.st.updated) / 6e4);
  return 'оновлено ' + (m < 1 ? 'щойно' : m < 60 ? `${m} хв тому` : `${Math.floor(m / 60)} год тому`);
}
const tick = () => document.querySelectorAll('.ago').forEach(e => { e.textContent = agoTxt(); });
setInterval(tick, 15000);

// ---------- спільні блоки ----------
const head = (t, s) => `<header class="hd"><div><h1>${t}</h1><p>${s}</p></div><span class="upd">${I('clock', 13)}<span class="ago"></span></span></header>`;
const chev = `<span class="chev">${I('chev', 18)}</span>`;
const aptRow = () => (S.st && S.apt ? S.st.apts.find(x => x.a === S.apt) : null);
const sub = () => `Квартира ${esc(S.apt)} · ` + (S.st && S.st.me ? '<a class="lnk" href="#" data-a="out">вийти</a>' : '<a class="lnk" href="#" data-a="chg">змінити</a>');
function nxt() {
  const s = S.st, n = nowH(), td = s.sched.today, tm = s.sched.tomorrow;
  if (s.mode === 'city') {
    if (!td && !tm) return 'Графік відключень ще не завантажено';
    if (td) { const x = td.segs.find(q => q[0] > n); if (x) return `Вимкнення о <b>${t2(x[0])}</b> · через <b>${du(x[0] - n)}</b>`; }
    if (tm && tm.segs.length) return `Вимкнення о <b>${t2(tm.segs[0][0])}</b> · через <b>${du(24 + tm.segs[0][0] - n)}</b>`;
    return 'Наступне вимкнення: графік на завтра ще не опубліковано';
  }
  if (s.mode === 'gen' || s.mode === 'off') {
    if (td) { const x = td.segs.find(q => q[0] <= n && n < q[1]); if (x) { let e = x[1]; if (e >= 24 && tm && tm.segs.length && tm.segs[0][0] === 0) e = 24 + tm.segs[0][1]; return `Світло з’явиться о <b>${t2(e % 24)}</b> · через <b>${du(e - n)}</b>`; } }
  }
  return '';
}
function statusCard() {
  const s = S.st, m = s.mode, nx = nxt();
  const since = m === 'unknown' ? 'датчики не передають дані' : `${s.est ? 'за графіком · ' : ''}з ${hm(s.since)} · вже ${dur((nowTs() - s.since) / 6e4)}`;
  return `<div class="st"><span class="si">${I(m === 'gen' ? 'gen' : 'pylon', 24)}</span><div class="sx"><b>${NM[m]}</b><span>${since}</span></div><button class="gb" data-a="dlg" aria-label="Графік відключень">${I('cc', 22)}<span>графік</span></button>${nx ? `<span class="nx">${I('clock', 12)}<span>${nx}</span></span>` : ''}</div>`;
}
function loginScr() {
  return head('Світло', 'Вхід до вашої квартири') + (S.list.length
    ? `<section class="c"><label class="sel"><span class="cap" style="font-size:12.5px">Квартира</span><select id="lapt" aria-label="Квартира"><option value="">— оберіть —</option>${S.list.map(x => `<option value="${esc(x)}"${x === S.lsel ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label><p class="cap" style="margin:10px 0">Введіть PIN-код вашої квартири. Його видає адміністратор.</p><input id="lpin" type="password" inputmode="numeric" autocomplete="one-time-code" placeholder="PIN-код" aria-label="PIN-код">${S.pinErr ? '<p class="err">Невірна квартира або PIN-код</p>' : ''}<div style="margin-top:10px"><button class="btn" data-a="lgo">Увійти</button></div></section>`
    : '<div class="note">Квартири ще не додані. Зверніться до адміністратора.</div>');
}
const loading = () => head('Світло', S.err ? 'Не вдалося завантажити дані' : 'Завантаження…');
function pick() {
  const s = S.st, list = s.apts;
  return head('Моя квартира', 'Оберіть вашу квартиру') + (list.length
    ? `<section class="c"><label class="sel"><span class="cap" style="font-size:12.5px">Квартира</span><select id="apt" aria-label="Квартира"><option value="">— оберіть —</option>${list.map(x => `<option value="${esc(x.a)}">${esc(x.a)}</option>`).join('')}</select></label></section>`
    : '<div class="note">Дані ще не надходили. Квартири з’являться після першого завантаження розрахунку в адмін-панелі або першої передачі від лічильників.</div>');
}

// ---------- вкладки ----------
function home() {
  const s = S.st; if (!s) return loading();
  const a0 = aptRow(); if (!a0) return pick();
  const m = s.mode, chip = ({ city: 'від міста', gen: 'від генератора' })[m] || 'немає живлення';
  const demo = !(a0.month || a0.today || a0.cur);
  const dem = { cur: 4.2, today: 11.8, yesterday: 13.4, month: 212, mc: 131, mg: 81, pk: 8.4 }, a = demo ? Object.assign({}, a0, dem) : a0;
  const week = demo ? [9.2, 11.8, 10.4, 13.1, 12.0, 14.2, 11.8].map((v, i) => ({ d: '', v, g: i % 3 === 1 ? v * 0.4 : 0 })) : (s.week || []);
  const dim = (() => { const [y, mo] = s.now.date.split('-'); return new Date(+y, +mo, 0).getDate(); })();
  const ms = s.apts.map(x => x.month).filter(x => x > 0), tot = demo ? 7800 : ms.reduce((q, x) => q + x, 0), houseAvg = demo ? 205 : (ms.length ? tot / ms.length : 0);
  const rank = demo ? 14 : s.apts.filter(x => x.month > a.month).length + 1, cnt = demo ? 38 : ms.length || s.apts.length;
  const share = tot ? a.month / tot * 100 : 0, vs = houseAvg ? (a.month / houseAvg - 1) * 100 : 0, fc = s.now.dom ? a.month / s.now.dom * dim : 0;
  const avg = s.now.dom ? a.month / s.now.dom : 0;
  const mt = a.mc + a.mg, cp = mt ? Math.round(a.mc / mt * 100) : 0, tf = s.sys && s.sys.tariff, amp = a.cur * 1000 / (3 * 230), dd = a.today - a.yesterday, ddp = a.yesterday ? Math.round(dd / a.yesterday * 100) : 0;
  const wmax = Math.max(1, ...week.map(w => w.v)), dmb = demo ? '<i class="dm">демо</i>' : '';
  const extra = `<div class="two"><div class="c mini2"><div class="ch">${I('bolt', 17)}<span class="cap" style="font-size:12.5px">Струм на фазу</span>${dmb}</div><div class="n">≈ ${f1(amp)} <u>А</u></div><div class="cap">на кожній із 3 фаз, при 230 В</div></div><div class="c mini2"><div class="ch">${I('stats', 17)}<span class="cap" style="font-size:12.5px">Пік сьогодні</span>${dmb}</div><div class="n">${a.pk ? f1(a.pk) : '—'} <u>кВт</u></div><div class="cap">${a.pk ? 'найбільше навантаження' : 'ще немає даних'}</div></div></div>
<div class="two"><div class="c mini2"><div class="ch">${I('cal', 17)}<span class="cap" style="font-size:12.5px">Прогноз на місяць</span>${dmb}</div><div class="n">≈ ${nf(fc)} <u>кВт·год</u></div><div class="cap">за темпом ${nf(avg)} на день</div></div><div class="c mini2"><div class="ch">${I('chart', 17)}<span class="cap" style="font-size:12.5px">До вчора</span>${dmb}</div><div class="n ${dd > 0 ? 'up' : 'dn'}">${dd > 0 ? '+' : ''}${ddp}<u>%</u></div><div class="cap">${dd > 0 ? 'більше' : 'менше'}, ніж учора</div></div></div>
<section class="c"><div class="ch">${I('users')}<span>Ваше місце в будинку</span>${dmb}</div><div class="tri"><div><div class="cap">Місце за місяць</div><b>${rank} <u>з ${cnt}</u></b></div><div><div class="cap">Частка будинку</div><b>${f1(share)} <u>%</u></b></div><div><div class="cap">До середнього</div><b class="${vs > 0 ? 'up' : 'dn'}">${vs > 0 ? '+' : ''}${Math.round(vs)} <u>%</u></b></div></div><div class="bar"><i style="width:${Math.min(100, share * 4)}%"></i></div><div class="cap" style="margin-top:6px">Середнє по будинку ${nf(houseAvg)} кВт·год за місяць</div></section>
<section class="c"><div class="ch">${I('meter')}<span>Місто й генератор цього місяця</span>${dmb}</div><div class="split"><i style="width:${cp}%;background:var(--ok-dot)"></i><i style="width:${100 - cp}%;background:var(--gen-dot)"></i></div><div class="rd"><i class="dt" style="background:var(--ok-dot)"></i><div><b>Місто</b><div class="cap">${cp}% місяця</div></div><strong>${nf(a.mc)} <u>кВт·год</u></strong></div><div class="rd"><i class="dt" style="background:var(--gen-dot)"></i><div><b>Генератор</b><div class="cap">${100 - cp}% місяця${tf ? ' · ≈ ' + nf(a.mg * tf) + ' грн' : ''}</div></div><strong>${nf(a.mg)} <u>кВт·год</u></strong></div></section>
<section class="c"><div class="ch">${I('chart')}<span>Останні 7 днів</span>${dmb}<span class="cap" style="margin-left:auto">кВт·год</span></div><div class="wk">${week.map(w => `<div><b>${f1(w.v)}</b><span style="height:${Math.max(4, w.v / wmax * 70)}px"><i style="height:${w.v ? Math.round(w.g / w.v * 100) : 0}%"></i></span><em>${esc(w.d)}</em></div>`).join('')}</div><div class="cap" style="margin-top:8px"><i class="lg" style="background:var(--ok-dot)"></i>місто <i class="lg" style="background:var(--gen-dot);margin-left:10px"></i>генератор</div></section>`;
  const volt = s.voltage.length ? s.voltage : [null, null, null];
  const vl = s.voltSrc === 'gen' ? 'генератор' : 'місто';
  return head('Моя квартира', sub()) + statusCard() + (demo ? '<div class="note" style="margin:10px 0">Датчики ще не підключені: на сторінці показано приклад даних.</div>' : '') +
    `<a class="c cur" href="#all"><div class="ch">${I('bolt')}<span>Поточне споживання</span></div><div class="big">${f1(a.cur)} <u>кВт</u></div><span class="pill">${chip}</span>${chev}</a>
<div class="two"><a class="c mini" href="#stats" data-a="per" data-v="day"><div class="ch">${I('cal', 17)}<span class="cap" style="font-size:12.5px">За сьогодні</span></div><div class="n">${fk(a.today)} <u>кВт</u></div><div class="cap">учора ${fk(a.yesterday)}</div>${chev}</a><a class="c mini" href="#stats" data-a="per" data-v="month"><div class="ch">${I('cal', 17)}<span class="cap" style="font-size:12.5px">Цього місяця</span></div><div class="n">${fk(a.month)} <u>кВт</u></div><div class="cap">з 1 ${esc(s.now.monthGen)} · ≈ ${nf(avg)} на день</div>${chev}</a></div>
${extra}
<section class="c"><div class="ch">${I('meter')}<span>Покази лічильника</span></div><div class="rd"><i class="dt" style="background:var(--ok-dot)"></i><div><b>Місто</b><div class="cap">за весь час</div></div><strong>${nf(a.city)} <u>кВт</u></strong></div><div class="rd"><i class="dt" style="background:var(--gen-dot)"></i><div><b>Генератор</b><div class="cap">за весь час</div></div><strong>${nf(a.gen)} <u>кВт</u></strong></div></section>
<section class="c"><div class="ch">${I('bolt')}<span>Напруга · ${vl}</span></div><div class="vt">${volt.map((x, i) => `<div><span class="ph">Фаза ${'ABC'[i]}</span><b>${x == null ? '—' : nf(x) + ' <u>В</u>'}</b></div>`).join('')}</div></section>
<section class="c"><div class="ch">${I('chart')}<span>Історія по місяцях</span><span class="cap">кВт</span></div>${s.history.length ? s.history.map(r => `<div class="rd"><b>${esc(r.m)}</b><div class="hs"><span><i class="dt" style="background:var(--gen-dot)"></i>генератор <b>${nf(r.gen)}</b></span><span><i class="dt" style="background:var(--ok-dot)"></i>місто <b>${nf(r.city)}</b></span></div></div>`).join('') : '<div class="cap" style="padding:8px 0">Історія з’явиться, коли мине перший повний місяць.</div>'}</section>`;
}
function all() {
  const s = S.st; if (!s) return loading();
  const h = s.house, rows = s.apts.slice().sort((p, q) => (q.a === S.apt) - (p.a === S.apt)).map(x => { const own = x.a === S.apt;
    return `<div class="c rw${own ? ' own' : ''}"><div><b>Кв. ${esc(x.a)}${own ? '<em>ви</em>' : ''}</b><div class="cap">сьогодні ${fk(x.today)} · цей місяць ${nf(x.month)}</div></div><div class="r"><div class="cap">поточне</div><b>${f1(x.cur)} кВт</b></div></div>`; }).join('');
  return head('Усі квартири', `${s.apts.length} квартир · споживання в кВт`) + statusCard() +
    `<section class="c cur"><div class="ch">${I('users')}<span>Увесь будинок</span></div><div class="tri"><div><div class="cap">Поточне</div><b>${f1(h.cur)} <u>кВт</u></b></div><div><div class="cap">За сьогодні</div><b>${nf(h.today)} <u>кВт</u></b></div><div><div class="cap">Цього місяця</div><b>${nf(h.month)} <u>кВт</u></b></div></div><div class="ld"><div class="top"><span class="cap">Завантаження генератора · ${nf(s.genNom || 260)} кВт</span><b>${h.load}%</b></div><div class="bar"><i style="width:${h.load}%"></i></div></div></section>${rows || '<div class="note">Квартир ще немає.</div>'}`;
}

function sys() {
  const s = S.st; if (!s) return loading(); const y = s.sys, on = s.mode === 'city' || s.mode === 'gen', act = y.src;
  const dm = f => f ? '<i class="dm">демо</i>' : '';
  const node = (k, l, ic) => `<div class="fn${on && act === k ? ' on ' + k : ''}"><span>${I(ic, 22)}</span><b>${l}</b><em>${on && act === k ? f1(y.p) + ' кВт' : '—'}</em></div>`;
  const flow = `<section class="c"><div class="ch">${I('bolt')}<span>Енергопотік</span>${dm(y.demo)}</div><div class="fl">${node('city', 'Місто', 'pylon')}<span class="ar${on && act === 'city' ? ' on' : ''}"></span><div class="fn hs"><span>${I('home', 22)}</span><b>Будинок</b><em>${f1(y.p)} кВт</em></div><span class="ar r${on && act === 'gen' ? ' on' : ''}"></span>${node('gen', 'Генератор', 'gen')}</div>
<div class="ld"><div class="top"><span class="cap">Завантаження генератора · ${nf(y.capKw)} кВт</span><b>${y.loadPct}%</b></div><div class="bar"><i style="width:${Math.min(100, y.loadPct)}%"></i></div></div></section>`;
  const tot = y.phases.reduce((q, x) => q + x.a, 0);
  const ph = `<section class="c"><div class="ch">${I('stats')}<span>Фази</span>${dm(y.demo)}</div><div class="ph">${y.phases.map((x, i) => `<div class="pc"><div class="cap">L${i + 1}</div><b>${f1(x.v)}<u> В</u></b><b>${f1(x.a)}<u> А</u></b><div class="cap">${f2(x.kw)} кВт</div><div class="bar"><i style="width:${Math.min(100, x.pct)}%"></i></div><div class="cap">${x.pct}% струму · ${x.kpct}% потужності</div></div>`).join('')}</div>
${[['Сумарний струм', f1(tot) + ' А'], ['Частота', y.freq == null ? '—' : f2(y.freq) + ' Гц'], ['cos φ', y.pf == null ? '—' : f2(y.pf)]].map(r => `<div class="row"><span>${r[0]}</span><b>${r[1]}</b></div>`).join('')}</section>`;
  const H = y.hist, now = s.now.ts, t0 = now - 864e5, mx = Math.max(1, ...H.map(h => h.p)) * 1.1, X = t => 10 + (t - t0) / 864e5 * 300, Y = p => 100 - p / mx * 90;
  let bands = '', line = '';
  H.forEach((h, i) => { const n = H[i + 1], x1 = X(h.t), x2 = n ? X(n.t) : X(now); bands += `<rect x="${x1.toFixed(1)}" y="8" width="${Math.max(0, x2 - x1 + 0.6).toFixed(1)}" height="92" fill="${h.m === 'gen' ? 'var(--gen-dot)' : 'var(--ok-dot)'}" opacity=".18"/>`; line += (i ? 'L' : 'M') + x1.toFixed(1) + ' ' + Y(h.p).toFixed(1); });
  const pv = H.map(h => h.p), avg = pv.length ? pv.reduce((q, x) => q + x, 0) / pv.length : 0;
  const chart = `<section class="c"><div class="ch">${I('clock')}<span>Потужність за добу</span>${dm(y.hDemo)}</div><svg viewBox="0 0 320 118" class="gr" role="img" aria-label="Графік потужності за добу">${bands}<path d="${line}" fill="none" stroke="var(--tx)" stroke-width="1.6" stroke-linejoin="round"/><path d="M10 100H310" stroke="var(--line)"/>${[0, 6, 12, 18, 24].map((h, i) => `<text x="${10 + i * 75}" y="115" font-size="8.5" fill="var(--mu)" text-anchor="${i === 0 ? 'start' : i === 4 ? 'end' : 'middle'}">${i === 4 ? 'зараз' : '−' + (24 - h) + ' г'}</text>`).join('')}</svg>
<div class="tri"><div><div class="cap">Максимум</div><b>${f1(Math.max(0, ...pv))} <u>кВт</u></b></div><div><div class="cap">Середнє</div><b>${f1(avg)} <u>кВт</u></b></div><div><div class="cap">Мінімум</div><b>${f1(pv.length ? Math.min(...pv) : 0)} <u>кВт</u></b></div></div><div class="cap" style="margin-top:8px"><i class="lg" style="background:var(--ok-dot)"></i>місто <i class="lg" style="background:var(--gen-dot);margin-left:10px"></i>генератор</div></section>`;
  const e = y.en, t = y.tariff, gt = t ? ' · ≈ ' + nf(e.dg * t) + ' грн' : '';
  const rows = [['Сьогодні, місто', nf(e.dc) + ' кВт·год'], ['Сьогодні, генератор', nf(e.dg) + ' кВт·год' + gt], ['За місяць, місто', nf(e.mc) + ' кВт·год'], ['За місяць, генератор', nf(e.mg) + ' кВт·год' + (t ? ' · ≈ ' + nf(e.mg * t) + ' грн' : '')], ['За весь час, місто', nf(e.ac) + ' кВт·год'], ['За весь час, генератор', nf(e.ag) + ' кВт·год']];
  const mx2 = [['Тариф генератора', t ? f2(t) + ' грн/кВт·год' : '—']].concat(y.fuel ? [['Витрата палива', f1(y.fuel.lph) + ' л/мотогод'], ['Ціна літра', f2(y.fuel.price) + ' грн']] : []);
  const acc = `<section class="c"><div class="ch">${I('fin')}<span>Обліки</span>${dm(y.enDemo)}</div>${rows.concat(mx2).map(r => `<div class="row"><span>${r[0]}</span><b>${r[1]}</b></div>`).join('')}<div class="cap" style="margin-top:8px">Вартість орієнтовна: кВт·год × кінцевий тариф останнього розрахунку.</div></section>`;
  return head('Енергія', 'Стан вводу та споживання') + statusCard() + flow + ph + chart + acc;
}
function stats() {
  const s = S.st; if (!s) return loading();
  const p = S.per, H = s.hours[p], tot = H.city + H.gen, cp = tot ? Math.round(H.city / tot * 100) : 0, gp = tot ? 100 - cp : 0, sm = p === 'day' ? ' s' : '';
  const seg = [['day', 'День'], ['month', 'Цей місяць'], ['all', 'Весь час']].map(([k, l]) => `<button class="${k === p ? 'on' : ''}" data-a="per" data-v="${k}">${l}</button>`).join('');
  const box = (l, v, pc, col, cls, ic) => `<section class="c"><div class="ch" style="--ic:${col}">${I(ic)}<span class="cap" style="font-size:12.5px">${l}</span></div><div class="n ${cls}${sm}">${dur(v)}</div><div class="bar"><i style="width:${pc}%;background:${col}"></i></div><div class="cap" style="margin-top:6px">${pc}% від ${dur(tot)}</div></section>`;
  let fuel; const D = s.month;
  if (p === 'day') fuel = '<div class="note">За день паливо, гроші та вартість кВт не рахуються: вони з’являються після закриття місяця.</div>';
  else if (!D) fuel = '<div class="note">Паливо, гроші та вартість кВт з’являться, коли буде закрито перший місяць.</div>';
  else {
    const fr = [['Паливо витрачено', nf(D.fuelL) + ' л'], ['Витрачено на паливо', nf(D.fuelCost) + ' грн'], ['Середня ціна літра', f2(D.price) + ' грн'], ['Витрата за годину', f1(D.fuelL / D.moto) + ' л/год'], ['Вартість 1 кВт', f2(D.start) + ' грн'], ['Тариф для мешканців', f2(D.final) + ' грн']];
    fuel = `<section class="c"><div class="top"><div class="ch">${I('drop')}<span>Паливо та вартість</span></div><span class="chip">${esc(D.title.split(' ')[0])} · закрито</span></div>${fr.map(r => `<div class="row"><span>${r[0]}</span><b>${r[1]}</b></div>`).join('')}</section><div class="note">Новий місяць триває: паливо, гроші та вартість кВт з’являться, коли його буде закрито.</div>`;
  }
  const ev = s.events.length ? s.events.map(e => `<div class="row"><span class="rl"><i class="dt" style="background:${e.mode === 'city' ? 'var(--ok-dot)' : e.mode === 'gen' ? 'var(--gen-dot)' : 'var(--red)'}"></i>${esc(e.text)}</span><span class="cap">${hm(e.ts)}</span></div>`).join('') : '<div class="cap" style="padding:8px 0">Подій ще не було.</div>';
  return head('Статистика', 'Будинок') + `<div class="seg">${seg}</div><div class="two">${box('Міське світло', H.city, cp, 'var(--ok-dot)', 'ok', 'pylon')}${box('Генератор', H.gen, gp, 'var(--gen-dot)', 'gn', 'gen')}</div>${fuel}<section class="c"><div class="ch">${I('clock')}<span>Останні події</span></div>${ev}</section>`;
}
function fin() {
  const s = S.st; if (!s) return loading();
  if (!aptRow()) return pick();
  if (S.finS === 'idle') loadFin();
  const h = head('Фінанси', sub());
  if (S.finS === 'idle' || S.finS === 'loading') return h + '<div class="note">Завантаження…</div>';
  if (S.finS === 'login') return h + `<section class="c"><div class="ch">${I('fin')}<span>Вхід до фінансів квартири ${esc(S.apt)}</span></div><p class="cap" style="margin:6px 0 10px">Введіть PIN-код вашої квартири. Його видає адміністратор.</p><input id="pin" type="password" inputmode="numeric" autocomplete="one-time-code" placeholder="PIN-код" aria-label="PIN-код">${S.pinErr ? '<p class="err">Невірний PIN-код</p>' : ''}<div style="margin-top:10px"><button class="btn" data-a="pin">Увійти</button></div></section>`;
  if (S.finS === 'none') return h + '<div class="note">Розрахунок для цієї квартири ще не завантажено.</div>';
  if (S.finS !== 'ok') return h + '<div class="note">Не вдалося завантажити дані. Спробуйте пізніше.</div>';
  if (S.fin.month.bal) {
    const D = S.fin.month, a = S.fin.row, debt = a.b < 0;
    return head('Фінанси', sub() + ' · ' + esc(D.title)) +
      `<section class="hero${debt ? '' : ' pos'}"><div class="ch">${I('fin')}<span>Ваш баланс</span></div><div class="big">${nf(a.b)} <u>грн</u></div><div>${debt ? 'потрібно доплатити' : 'на вашому рахунку'}</div></section>
<section class="c">${[['Показання на початок ' + D.mg, nf(a.s) + ' кВт·год']].concat(a.c > 0 ? [['Спожито з початку місяця', nf(a.c) + ' кВт·год']] : []).map(r => `<div class="row"><span>${esc(r[0])}</span><b>${r[1]}</b></div>`).join('')}</section>
<p class="cap ctr">Баланс оновлено з урахуванням поступивших платежів. Розрахунок за ${esc(D.mn)} з’явиться після закриття місяця.</p>
<p class="cap ctr"><a class="lnk" href="#" data-a="out">Вийти</a> · <a class="lnk" href="/admin">Адмін</a></p>`;
  }
  const D = S.fin.month, a = S.fin.row, debt = a.r < 0, pre = a.t, sum = debt ? pre - a.r : Math.max(0, pre - a.r);
  return head('Фінанси', sub() + ' · ' + esc(D.title)) +
    `<section class="hero${debt ? '' : ' pos'}"><div class="ch">${I('fin')}<span>Залишок коштів</span></div><div class="big">${nf(a.r)} <u>грн</u></div><div>${debt ? 'потрібно доплатити' : 'на вашому рахунку'}</div></section>
<section class="c info"><div class="ch">${I('cal')}<span>Передоплата на ${esc(D.nx)}</span></div><div class="big s">${nf(pre)} <u>грн</u></div><div class="cap">дорівнює сумі за ${esc(D.mg)}</div><div class="row"><span>${debt ? 'Разом із доплатою' : 'З урахуванням залишку'}</span><b>${nf(sum)} грн</b></div></section>
<section class="c">${[['Баланс на початок ' + D.mg, nf(a.b) + ' грн'], ['Спожито за місяць', nf(a.c) + ' кВт'], ['За електроенергію', nf(a.m) + ' грн'], ['Інші витрати', nf(a.o) + ' грн'], ['Усього до сплати', nf(a.t) + ' грн']].map(r => `<div class="row"><span>${esc(r[0])}</span><b>${r[1]}</b></div>`).join('')}</section>
<p class="cap ctr"><a class="lnk" href="#" data-a="out">Вийти</a> · <a class="lnk" href="/admin">Адмін</a></p>`;
}

// ---------- графік відключень ----------
function day(title, segs, now) {
  let tot = 0, out = [], p = 0;
  segs.forEach(([s, e]) => { if (s > p) out.push([p, s, 0]); out.push([s, e, 1]); p = e; tot += e - s; });
  if (p < 24) out.push([p, 24, 0]);
  const pr = Math.round(tot / 24 * 100);
  const bar = segs.map(([s, e]) => `<span style="left:${s / 24 * 100}%;width:${(e - s) / 24 * 100}%"></span>`).join('') + (now == null ? '' : `<em style="left:${now / 24 * 100}%"></em>`);
  return `<div><b>${title}</b><div class="tl">${bar}</div><div class="cap tk"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>${out.map(([s, e, k]) => `<div class="row"><span class="rl"><i class="dt" style="background:${k ? 'var(--red)' : 'var(--ok-dot)'}"></i>${t2(s)}–${t2(e)}</span><span class="cap">${du(e - s)}</span></div>`).join('')}<div class="cap" style="margin-top:12px">Разом за добу</div><div class="two sm"><div class="bad"><div class="cap">Без світла</div><b>${du(tot)} · ${pr}%</b></div><div class="good"><div class="cap">Зі світлом</div><b>${du(24 - tot)} · ${100 - pr}%</b></div></div></div>`;
}
const noDay = (t, txt) => `<div><b>${t}</b><div class="note ctr" style="margin-top:10px">${I('clock', 22)}<br><b style="color:var(--tx)">${txt}</b></div></div>`;
function openDlg() {
  const s = S.st; if (!s) return;
  const n = nowH(), td = s.sched.today, tm = s.sched.tomorrow;
  const a = td ? day('Сьогодні, ' + s.sched.todayLabel, td.segs, n) : noDay('Сьогодні, ' + s.sched.todayLabel, 'Графіка на сьогодні ще немає');
  const b = tm ? day('Завтра, ' + s.sched.tomorrowLabel, tm.segs) : noDay('Завтра, ' + s.sched.tomorrowLabel, 'Графіка на завтра ще немає<br><span class="cap" style="font-weight:400">Зазвичай він з’являється близько 21–22 години вечора</span>');
  let now = '';
  if (td) {
    const cur = td.segs.find(q => q[0] <= n && n < q[1]);
    if (cur) now = `<div class="nw"><i class="dt" style="background:var(--red)"></i><span>Зараз за графіком: <b>світла немає, до ${t2(cur[1] % 24)}</b></span></div>`;
    else { const nx = td.segs.find(q => q[0] > n); now = `<div class="nw"><i class="dt" style="background:var(--ok-dot)"></i><span>Зараз за графіком: <b>${nx ? 'світло є, до ' + t2(nx[0]) : 'світло є до кінця доби'}</b></span></div>`; }
  }
  dlg.innerHTML = `<div class="sheet"><div class="grab"></div><div class="top"><div><h2>Графік відключень</h2><span class="chip">Група ${esc(s.sched.group)}</span></div><button class="x" data-a="x" aria-label="Закрити">${I('x')}</button></div>${a}${b}${now}</div>`;
  if (!dlg.open) dlg.showModal();
}

// ---------- рендер та події ----------
function render() {
  document.body.dataset.mode = S.st && S.st.mode === 'gen' ? 'gen' : 'city';
  if (!S.auth) { $('app').innerHTML = loginScr(); $('nav').innerHTML = ''; return; }
  $('app').innerHTML = ({ home, all, sys, stats, fin })[S.view]();
  $('nav').innerHTML = '<div>' + Object.keys(TN).map(k => `<button class="tab${k === S.view ? ' on' : ''}" data-a="tab" data-v="${k}"${k === S.view ? ' aria-current="page"' : ''}>${I(k, 22)}${TN[k]}</button>`).join('') + '</div>';
  tick(); if (dlg.open) openDlg();
}
function softRender() { const t = document.activeElement && document.activeElement.tagName; if (t === 'INPUT' || t === 'SELECT') return; render(); }
async function load() {
  try {
    const r = await fetch('/api/state' + (S.apt ? '?apt=' + encodeURIComponent(S.apt) : ''), { cache: 'no-store' });
    if (r.status === 401) {
      if (!S.auth && S.list.length) return;
      S.auth = false; S.st = null; S.err = 0;
      try { S.list = (await (await fetch('/api/apts', { cache: 'no-store' })).json()).apts || []; } catch (_) {}
    } else {
      if (!r.ok) throw 0;
      S.st = await r.json(); S.at = Date.now(); S.err = 0; S.auth = true;
      const pv = new URLSearchParams(location.search).get('preview'); // ?preview=city або ?preview=gen: лише перегляд інтерфейсу
      if (pv === 'city' || pv === 'gen') { S.st.mode = pv; S.st.est = false; { const y = S.st.sys; y.src = pv; y.capKw = S.st.genNom; y.loadPct = pv === 'gen' ? Math.min(100, Math.round(y.p / y.capKw * 100)) : 0; } S.st.since = S.st.since || Date.now(); }
      if (S.st.me) { S.apt = S.st.me; try { localStorage.setItem('apt', S.apt); } catch (_) {} }
    }
  } catch (e) { S.err = 1; }
  softRender();
}
async function loginGo() {
  const sel = $('lapt'), p = $('lpin'); if (!sel || !p || !sel.value || !p.value) return;
  S.lsel = sel.value;
  try { const r = await fetch('/api/apt-login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ apt: sel.value, pin: p.value }) }); S.pinErr = r.ok ? 0 : 1; } catch (e) { S.pinErr = 1; }
  if (S.pinErr) { render(); return; }
  S.apt = sel.value; S.finS = 'idle'; S.pinErr = 0; load();
}
async function loadFin() {
  S.finS = 'loading';
  try { const r = await fetch('/api/finance?apt=' + encodeURIComponent(S.apt), { cache: 'no-store' }); if (r.status === 401) S.finS = 'login'; else if (!r.ok) S.finS = 'none'; else { S.fin = await r.json(); S.finS = 'ok'; } } catch (e) { S.finS = 'err'; }
  render();
}
async function pinGo() {
  const el = $('pin'); if (!el || !el.value) return;
  try { const r = await fetch('/api/apt-login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ apt: S.apt, pin: el.value }) }); S.pinErr = r.ok ? 0 : 1; } catch (e) { S.pinErr = 1; }
  S.finS = S.pinErr ? 'login' : 'idle'; render();
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a, v = b.dataset.v;
  if (a === 'per') S.per = v;
  else if (a === 'dlg') openDlg();
  else if (a === 'x') dlg.close();
  else if (a === 'tab') location.hash = v;
  else if (a === 'pin') pinGo();
  else if (a === 'lgo') loginGo();
  else if (a === 'chg') { e.preventDefault(); S.apt = null; S.finS = 'idle'; try { localStorage.removeItem('apt'); } catch (_) {} render(); }
  else if (a === 'out') { e.preventDefault(); fetch('/api/logout', { method: 'POST' }).then(() => { S.finS = 'idle'; S.apt = null; S.fin = null; try { localStorage.removeItem('apt'); } catch (_) {} load(); }); }
});
document.addEventListener('change', e => { if (e.target.id === 'apt' && e.target.value) { S.apt = e.target.value; S.finS = 'idle'; try { localStorage.setItem('apt', S.apt); } catch (_) {} load(); } });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'pin') pinGo();
  if (e.key === 'Enter' && e.target.id === 'lpin') loginGo(); });
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
function route() { const h = location.hash.slice(1); S.view = TN[h] ? h : 'home'; if (S.view === 'fin') S.finS = 'idle'; render(); window.scrollTo(0, 0); }
window.addEventListener('hashchange', route);
route(); load(); setInterval(load, 15000);
