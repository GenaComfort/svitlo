'use strict';
// Світло: клієнт. Дані беремо з /api/state (кожні 15 с) та /api/finance (за PIN-кодом квартири).
const $ = id => document.getElementById(id), dlg = $('dlg');
const S = { view: 'home', per: 'day', cp: 'day', apt: null, st: null, at: 0, fin: null, finS: 'idle', err: 0, pinErr: 0, auth: true, list: [], lpin: '' };
try { S.apt = localStorage.getItem('apt') || null; localStorage.removeItem('src'); } catch (_) {}

const P = { sys: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4"/>', bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/>', cal: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/><path d="M8 14h.01M12 14h.01M16 14h.01"/>', cc: '<rect x="3" y="5" width="15" height="15" rx="3"/><path d="M8 3v4M13 3v4M3 10h15"/><circle cx="17" cy="17" r="4.5"/><path d="M17 15v2l1.2 1"/>', meter: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M7 10h10M7 14h4"/>', pylon: '<path d="M12 3l-5 18M12 3l5 18M8.5 9h7M7.5 14h9M9 9l6 5M15 9l-6 5M9 3h6"/>', gen: '<rect x="3" y="7" width="18" height="11" rx="2.5"/><path d="M12 9.5l-2.5 3.5h4L11 16.5M6 18v2M18 18v2"/>', chart: '<path d="M5 20V11M12 20V5M19 20v-7"/>', stats: '<path d="M5 20V11M12 20V5M19 20v-7"/>', home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>', all: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M10 21v-5h4v5"/>', fin: '<rect x="3" y="6" width="18" height="14" rx="3"/><path d="M3 10h18"/><circle cx="16.5" cy="14.5" r="1"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', drop: '<path d="M12 3c3 4 6 7 6 11a6 6 0 0 1-12 0c0-4 3-7 6-11z"/>', chev: '<path d="M9 6l6 6-6 6"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', users: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.5 3-6 6-6s6 2.5 6 6M16 11a3 3 0 0 0 0-6M17 14c2.5.5 4 2.5 4 6"/>' };
const I = (n, s = 18) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n]}</svg>`;
const TN = { home: 'Квартира', all: 'Квартири', sys: 'Енергія', stats: 'Статистика', fin: 'Фінанси' };
const NM = { city: 'Міська мережа', gen: 'Генератор', off: 'Світла немає', unknown: 'Немає даних' };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = n => { n = Math.round(+n) || 0; return (n < 0 ? '−' : '') + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); };
const f1 = n => (+n || 0).toFixed(1).replace('.', ',');
const f2 = n => (+n || 0).toFixed(2).replace('.', ',');
const dpct = (a, b) => (b ? Math.round((a / b - 1) * 100) : 0);
const dl = (a, b) => { const d = dpct(a, b); return `<span class="${d > 0 ? 'up' : 'dn'}">${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d)}%</span>`; };
const wdn = ts => new Intl.DateTimeFormat('uk-UA', { timeZone: S.st ? S.st.now.tz : 'Europe/Kyiv', weekday: 'long' }).format(ts);
const dmH = ts => new Intl.DateTimeFormat('uk-UA', { timeZone: S.st ? S.st.now.tz : 'Europe/Kyiv', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ts);
const dmo = ts => new Intl.DateTimeFormat('uk-UA', { timeZone: S.st ? S.st.now.tz : 'Europe/Kyiv', day: '2-digit', month: '2-digit' }).format(ts);
const fk = n => (+n >= 100 ? nf(n) : f1(n));

// ---------- час ----------
const nowTs = () => (S.st ? S.st.now.ts + (Date.now() - S.at) : Date.now());
const nowH = () => (S.st ? Math.min(23.99, S.st.now.hour + (Date.now() - S.at) / 36e5) : 0);
const hm = ts => new Intl.DateTimeFormat('uk-UA', { timeZone: S.st ? S.st.now.tz : 'Europe/Kyiv', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ts);
const t2 = x => { const h = Math.floor(x), i = Math.round((x - h) * 60); return String(h).padStart(2, '0') + ':' + String(i).padStart(2, '0'); };
const dur = min => { min = Math.max(0, Math.round(min)); const h = Math.floor(min / 60), m = min % 60; return h ? (m ? `${h} год ${m} хв` : `${h} год`) : `${m} хв`; };
const dn = d => d + ' ' + (d % 10 === 1 && d % 100 !== 11 ? 'день' : [2, 3, 4].includes(d % 10) && ![12, 13, 14].includes(d % 100) ? 'дні' : 'днів');
const durD = min => { min = Math.max(0, Math.round(min)); const d = Math.floor(min / 1440); return d ? dn(d) + (min % 1440 ? ' ' + dur(min % 1440) : '') : dur(min); }; // скільки було / не було світла: з днями
const du = hrs => dur(hrs * 60);
function agoTxt() {
  if (!S.st) return S.err ? 'немає зв’язку' : 'завантаження…';
  if (S.err && S.at) return 'дані на ' + hmT(S.at);
  if (!S.st.updated) return 'немає даних від датчиків';
  const m = Math.floor((nowTs() - S.st.updated) / 6e4);
  return 'оновлено ' + (m < 1 ? 'щойно' : m < 60 ? `${m} хв тому` : `${Math.floor(m / 60)} год тому`);
}
const tick = () => document.querySelectorAll('.ago').forEach(e => { e.textContent = agoTxt(); });
setInterval(tick, 15000);

// ---------- спільні блоки ----------
const head = (t, s) => `<header class="hd"><div><h1>${t}</h1><p>${s}</p></div><span class="upd">${I('clock', 13)}<span class="ago"></span></span></header>`;
const flowAnim = (m, kw) => { const on = (m === 'city' || m === 'gen') && kw > 0.004, col = m === 'gen' ? 'var(--gen-dot)' : 'var(--ok-dot)', d = Math.max(1.6, Math.min(3.4, 3.4 - kw * 0.3)).toFixed(2),
  src = m === 'gen' ? '<g transform="translate(0 4)"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + P.gen + '</svg></g>' : '<g transform="translate(0 4)"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + P.pylon + '</svg></g>',
  dots = on ? [0, 1, 2].map(i => `<circle class="fd" r="2.6" cx="30" cy="16" style="animation-delay:${(-i * d / 3).toFixed(2)}s;animation-duration:${d}s"/>`).join('') : '';
  return `<svg class="flow" viewBox="0 0 116 32" width="116" height="32" aria-hidden="true" style="color:${on ? col : 'var(--mu)'};--fc:${col}"><g class="fi">${src}</g><line x1="30" y1="16" x2="86" y2="16" stroke="currentColor" stroke-width="1.6" stroke-dasharray="2 4" stroke-linecap="round" opacity="${on ? .45 : .3}"/>${dots}<g class="fi" transform="translate(90 0)"><g transform="translate(0 4)"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${P.home}</svg></g></g></svg>`; };
const chev = `<span class="chev">${I('chev', 18)}</span>`;
const aptRow = () => (S.st && S.apt ? S.st.apts.find(x => x.a === S.apt) : null);
const sub = () => S.apt === 'info' ? 'Режим перегляду · <a class="lnk" href="#" data-a="gout">увійти в квартиру</a>' : `Квартира ${esc(S.apt)} · ` + (S.st && S.st.me ? '<a class="lnk" href="#" data-a="out">вийти</a>' : '<a class="lnk" href="#" data-a="chg">змінити</a>');
const emT = () => !!(S.st && S.st.sched.emerg && S.st.sched.emerg.today);
const sinceT = t => { const m = (nowTs() - t) / 6e4, d = new Date(t).toLocaleDateString('uk-UA', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Kyiv' }); return `з ${m >= 1440 ? d + ', ' : ''}${hm(t)} · ${m >= 1440 ? ('вже ' + durD(m)).replace(/ /g, '\u00a0') : 'вже ' + durD(m)}`; };
const promT = () => { const p = S.st && S.st.sched.prom; return p ? `світло очікується ${p.kind}\u00a0${p.t}` : ''; };
function nxt() { // коротко, щоб влізло в один рядок: обіцяний час замінює решту підказки
  const p = promT(), s = S.st, td = s.sched.today, n = nowH(); if (p && emT()) return `<b>Екстрені відключення</b> · ${p}`;
  if (p && !(td && td.segs.some(q => q[0] <= n && n < q[1]))) return `<b>${p[0].toUpperCase() + p.slice(1)}</b>`;
  return nxt0(); }
function nxt0() {
  const s = S.st, n = nowH(), td = s.sched.today, tm = s.sched.tomorrow;
  if (emT() && s.mode !== 'unknown') return '<b>Екстрені відключення</b> · графік не діє';
  if (s.mode === 'city') {
    if (!td && !tm) return 'Графік відключень ще не завантажено';
    if (td) { const c = td.segs.find(q => q[0] <= n && n < q[1]); if (c) return `За графіком вимкнення <b>${t2(c[0])}–${t2(c[1] % 24 || 24)}</b> · світло поки є`; }
    if (td) { const x = td.segs.find(q => q[0] > n); if (x) return `Вимкнення о <b>${t2(x[0])}</b> · через <b>${du(x[0] - n)}</b>`; }
    if (tm && tm.segs.length) return `Вимкнення о <b>${t2(tm.segs[0][0])}</b> · через <b>${du(24 + tm.segs[0][0] - n)}</b>`;
    return 'Наступне вимкнення: графік на завтра ще не опубліковано';
  }
  if (s.mode === 'gen' || s.mode === 'off') {
    if (td) { const x = td.segs.find(q => q[0] <= n && n < q[1]); if (x) { let e = x[1]; if (e >= 24 && tm && tm.segs.length && tm.segs[0][0] === 0) e = 24 + tm.segs[0][1]; return `Світло з’явиться о <b>${t2(e % 24)}</b> · через <b>${du(e - n)}</b>`; } }
    if (!td) return 'Графік на сьогодні ще не опубліковано';
    // за графіком зараз відключення немає: вимкнули раніше, ще не ввімкнули або вимкнули позапланово
    const A = td.segs.concat(tm ? tm.segs.map(q => [q[0] + 24, q[1] + 24]) : []), M = []; for (const q of A) { const l = M[M.length - 1]; if (l && q[0] <= l[1]) l[1] = Math.max(l[1], q[1]); else M.push([q[0], q[1]]); }
    const x = M.find(q => q[0] > n), st = n - (nowTs() - s.since) / 36e5, pv = M.filter(q => q[1] <= n && q[1] > st).pop();
    if (x && x[0] - n <= 1) return `Світло з’явиться о <b>${t2(x[1] % 24)}</b> · за графіком <b>${t2(x[0] % 24)}–${t2(x[1] % 24 || 24)}</b>`;
    return (pv ? `За графіком було до <b>${t2(pv[1] % 24 || 24)}</b>` : 'Позапланове відключення') + (x ? ` · наступне о <b>${t2(x[0] % 24)}</b>` : '');
  }
  return '';
}
function statusCard() {
  const s = S.st, m = s.mode, nx = nxt();
  const since = m === 'unknown' ? 'датчики не передають дані' : `${s.forced ? 'встановлено вручну · ' : s.est ? 'за графіком · ' : ''}${sinceT(s.since)}`;
  return `<div class="st"><span class="si">${I(m === 'gen' && !s.nogen ? 'gen' : 'pylon', 24)}</span><div class="sx"><b>${s.nogen ? (m === 'gen' || m === 'off' ? 'Світла немає' : m === 'city' ? 'Світло є' : NM[m]) : m === 'gen' ? 'Генератор' : NM[m]}</b><span>${m === 'gen' && !s.nogen && !s.est && !s.forced ? 'працює ' : ''}${since}</span></div><button class="gb" data-a="dlg" aria-label="Графік відключень">${I('cc', 22)}<span>графік</span></button>${nx ? `<span class="nx">${I('clock', 12)}<span>${nx}</span></span>` : ''}</div>`;
}
function loginScr() {
  return head('Світло', 'Вхід до вашої квартири') + (S.list.length
    ? `<section class="c"><label class="sel"><span class="cap" style="font-size:12.5px">Квартира</span><select id="lapt" aria-label="Квартира"><option value="">— оберіть —</option>${S.list.map(x => `<option value="${esc(x)}"${x === S.lsel ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label><p class="cap" style="margin:10px 0">Введіть PIN-код вашої квартири. Його видає адміністратор.</p><input id="lpin" type="password" inputmode="numeric" autocomplete="one-time-code" placeholder="PIN-код" aria-label="PIN-код">${S.pinErr ? '<p class="err">Невірна квартира або PIN-код</p>' : ''}<div style="margin-top:10px"><button class="btn" data-a="lgo">Увійти</button></div></section>`
    : '<div class="note">Квартири ще не додані. Зверніться до адміністратора.</div>') +
    `<section class="c" style="margin-top:14px"><b style="font-size:15px">Немає PIN-коду?</b><p class="cap" style="margin:6px 0 10px">Можна дивитися, чи є світло в будинку, графік відключень і отримувати сповіщення — без входу в квартиру.</p><button class="btn alt" data-a="guest" style="width:100%">Переглядати без квартири</button></section>`;
}
const loading = () => head('Світло', S.err ? 'Не вдалося завантажити дані' : 'Завантаження…');
function pick() {
  const s = S.st, list = s.apts;
  return head('Моя квартира', 'Оберіть вашу квартиру') + (list.length
    ? `<section class="c"><label class="sel"><span class="cap" style="font-size:12.5px">Квартира</span><select id="apt" aria-label="Квартира"><option value="">— оберіть —</option>${list.map(x => `<option value="${esc(x.a)}">${esc(x.a)}</option>`).join('')}</select></label></section>`
    : '<div class="note">Дані ще не надходили. Квартири з’являться після першого завантаження розрахунку в адмін-панелі або першої передачі від лічильників.</div>');
}

// ---------- вкладки ----------
// ---------- режим без генератора / перегляду: «лампа», день на шкалі, далі за графіком ----------
const hmS = h => t2(((h % 24) + 24) % 24) === '00:00' && h >= 24 ? '24:00' : t2(((h % 24) + 24) % 24);
function tlBars(plan, fact, up, nowH) { // дві смуги: графік (план) і факт; up — до якої години є факт; nowH — лінія «зараз»
  const P = (plan || []).slice().sort((a, b) => a[0] - b[0]), pl = []; let c = 0; for (const z of P) { if (z[0] > c) pl.push([c, z[0], 'Gs']); pl.push([Math.max(c, z[0]), z[1], 'Rs']); c = Math.max(c, z[1]); } if (c < 24) pl.push([c, 24, 'Gs']);
  const fa = [], F = (fact || []).slice().sort((a, b) => a[0] - b[0]); let k = 0; for (const z of F) { if (z[0] > k + .01) fa.push([k, z[0], 'F']); fa.push([z[0], z[1], z[2] === 'c' ? 'G' : 'R']); k = Math.max(k, z[1]); } if (k < 24) fa.push([k, 24, 'F']);
  const row = (l, a) => `<div class="tlr"><span class="l">${l}</span><div class="tbar">${a.map(([x, y, cl]) => y > x ? `<b class="${cl}" style="width:${((y - x) / 24 * 100).toFixed(3)}%"></b>` : '').join('')}</div></div>`;
  return `<div class="tlw">${plan ? row('Графік', pl) : ''}${row('Факт', fa)}${nowH != null ? `<div class="tnow" style="left:calc(56px + (100% - 56px) * ${(nowH / 24).toFixed(4)})"><span>${t2(nowH)}</span></div>` : ''}<div class="tax"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div></div>`;
}
const tlLeg = () => '<div class="tleg"><span><i style="background:#5BBF8E"></i>світло</span><span><i style="background:#E58E84"></i>без світла</span><span><i style="background:#E3E6DF"></i>ще попереду / немає даних</span></div>';
const cmpPl = d => { if (!d || !d.plan || d.demo) return ''; const fl = d.fc, pl = Math.round(d.up * 60) - d.pOutU, df = fl - pl; if (Math.abs(df) < 5) return '<div class="tcmp cg">Світло як за графіком</div>'; return `<div class="tcmp ${df > 0 ? 'cg' : 'cr'}">${df > 0 ? '+' : '−'}${dur(Math.abs(df))} світла ${df > 0 ? 'більше' : 'менше'}, ніж за графіком</div>`; };
function homeNg() {
  const s = S.st; if (!s) return loading(); const m = s.mode, n = nowH(), td = s.sched.today, tm = s.sched.tomorrow, on = m === 'city', off = m === 'gen' || m === 'off', H = s.hours.day;
  // плашка графіка в «лампі»
  let nb = '', ns = '';
  if (on) { const c = td && td.segs.find(q => q[0] <= n && n < q[1]), x = td && td.segs.find(q => q[0] > n);
    if (c) { nb = `За графіком вимкнення ${t2(c[0])}–${hmS(c[1])}`; ns = 'світло поки є' + (x ? ` · далі ${t2(x[0])}–${hmS(x[1])}` : ''); }
    else if (x) { nb = `За графіком вимкнення о ${t2(x[0])}`; ns = `через ${du(x[0] - n)}`; }
    else if (tm && tm.segs.length) { nb = `Завтра вимкнення о ${t2(tm.segs[0][0])}`; ns = 'сьогодні за графіком більше відключень немає'; }
    else if (td) { nb = 'Сьогодні відключень за графіком більше немає'; ns = 'графік на завтра ще не опубліковано'; }
    else nb = 'Графік ще не опубліковано'; }
  else if (off) { const x = td && td.segs.find(q => q[0] <= n && n < q[1]);
    if (x) { let e = x[1]; if (e >= 24 && tm && tm.segs.length && tm.segs[0][0] === 0) e = 24 + tm.segs[0][1]; nb = `За графіком світло о ${t2(e % 24)}`; ns = `через ${du(e - n)}`; }
    else { nb = 'Позапланове відключення'; ns = 'за графіком зараз світло мало бути'; } }
  if (emT() && (on || off)) { nb = 'Екстрені відключення'; ns = 'графік зараз не діє'; }
  if (off && promT()) ns = promT();
  const st = m === 'unknown' ? 'датчик не передає дані' : `${sinceT(s.since)}`;
  const hasObs = !!s.obs;
  const lamp = `<section class="lamp ${off ? 'off' : 'on'}"><div class="bulb"><span>💡</span></div><div class="lbig">${on ? 'Світло є' : off ? 'Світла немає' : 'Немає даних'}</div><div class="lsub">${st}</div>
${nb ? `<button class="lnote" data-a="dlg"><span><b>${nb}</b>${ns ? `<small>${ns}</small>` : ''}</span>${I('chev', 18)}</button>` : ''}
${hasObs ? `<div class="ltot"><span class="t">Сьогодні</span><span class="pg">${durD(H.city)} зі світлом</span><span class="pr">${durD(H.gen)} без світла</span></div>` : ''}</section>`;
  // день на шкалі
  const d0 = (s.pf || [])[0], real = d0 && !d0.demo;
  const day = `<section class="c"><div class="row2"><span class="h3">Сьогодні, ${esc(s.sched.todayLabel || '')}</span><span class="cap">черга ${esc(s.sched.group || '')}</span></div>${real ? tlBars(d0.plan, d0.fact, d0.up, n) + tlLeg() + cmpPl(d0) : (td ? tlBars(td.segs, [], 0, n) + '<div class="cap" style="margin-top:8px">Фактичні дані з’являться, щойно датчик почне передавати.</div>' : '<div class="nodat"><b>Даних ще немає</b>Графік і фактичні дані з’являться тут</div>')}</section>`;
  // далі за графіком
  const rows = []; if (td) for (const q of td.segs) { if (q[1] <= n) continue; if (q[0] <= n) rows.push(`<div class="nli nowr"><i class="dt dr"></i>Зараз без світла до ${hmS(q[1])}<em>ще ${du(q[1] - n)}</em></div>`); else rows.push(`<div class="nli"><i class="dt dr"></i>${t2(q[0])}–${hmS(q[1])}<em>без світла · через ${du(q[0] - n)}</em></div>`); }
  if (emT()) rows.unshift('<div class="nli"><i class="dt dr"></i>Екстрені відключення: графік зараз не діє</div>');
  const nxtC = `<section class="c"><span class="h3">Далі за графіком</span>${rows.join('') || (td ? '<div class="nli"><i class="dt dg"></i>Сьогодні відключень більше немає</div>' : '')}<div class="nli"><b style="font-size:13.5px">Завтра${s.sched.tomorrowLabel ? ', ' + esc(s.sched.tomorrowLabel) : ''}</b><em>${tm ? (tm.segs.length ? tm.segs.map(q => t2(q[0]) + '–' + hmS(q[1])).join(' · ') : 'без відключень') : 'графік ще не опубліковано'}</em></div></section>`;
  // тиждень
  const L = (s.ldays || []), obsD = s.obs ? new Date(s.obs).toLocaleDateString('sv-SE', { timeZone: 'Europe/Kyiv' }) : null, mx = 1440;
  const wk = `<section class="c"><div class="row2"><span class="h3">За тиждень</span><span class="cap">години</span></div>${hasObs ? `<div class="wkb">${L.map(d => { const na = !obsD || d.d < obsD; return `<div>${na ? '<span class="na"></span>' : `<s style="height:${(d.g / mx * 100).toFixed(1)}%"></s><i style="height:${(d.c / mx * 100).toFixed(1)}%"></i>`}<em>${DWU[new Date(d.d + 'T12:00:00').getDay()]}</em></div>`; }).join('')}</div>${tlLeg().replace('ще попереду / немає даних', 'даних ще немає')}` : '<div class="nodat"><b>Даних ще немає</b>Статистика з’явиться, коли датчик пропрацює хоча б добу</div>'}</section>`;
  return `<div class="ngtop"><b>${s.guest ? 'Світло Комфорт' : 'Квартира ' + esc(S.apt)}</b>${s.guest ? '<a class="lnk" href="#" data-a="gout">увійти в квартиру</a>' : (s.me ? '<a class="lnk" href="#" data-a="out">вийти</a>' : '<a class="lnk" href="#" data-a="chg">змінити</a>')}</div>` +
    (s.demo2 ? '<div class="note" style="margin:0 0 10px">Демо-акаунт 0/1: так бачать квартири, не підключені до генератора.</div>' : '') +
    lamp + day + nxtC + wk + '<a class="c nglink" href="#stats"><span>Статистика: графік і факт, відключення, події</span>' + I('chev', 18) + '</a>' + pushCard();
}
function statsNg() {
  const s = S.st; if (!s) return loading(); const p = S.per || 'day', P = { day: 'День', week: 'Тиждень', month: 'Місяць', year: 'Рік' }, H = s.hours[p] || { city: 0, gen: 0 }, tot = H.city + H.gen, hasObs = !!s.obs;
  const pct = v => tot ? Math.round(v / tot * 100) : 0, O = s.outs.demo ? null : s.outs[p];
  const box = (cl, k, v, extra) => `<div class="bx ${cl}"><div class="k">${k}</div><div class="n">${hasObs ? dur(v) : '—'}</div>${extra}</div>`;
  const pw = { day: 'сьогодні', week: 'за тиждень', month: 'за місяць', year: 'за рік' }[p], bar = (v, c) => `<div class="pb"><i style="width:${pct(v)}%;background:${c}"></i></div><div class="bcap">${hasObs ? pct(v) + '% ' + pw : pw}</div>`;
  const boxes = `<div class="two2">${box('bg', 'Світло є', H.city, bar(H.city, '#1E9E63'))}${box('br', 'Світла немає', H.gen, bar(H.gen, '#C42F27'))}</div>`;
  const outC = `<section class="c"><span class="h3">Відключення</span>${O && hasObs ? `<div class="st4"><div><span class="cap">Кількість</span><b>${O.n}</b></div><div><span class="cap">Середня тривалість</span><b>${O.n ? durD(O.avg) : '—'}</b></div><div><span class="cap">Найдовше без світла</span><b>${O.mxO ? durD(O.mxO) : '—'}</b></div><div><span class="cap">Найдовше зі світлом</span><b>${O.mxL ? durD(O.mxL) : '—'}</b></div></div>` : '<div class="nodat"><b>Даних ще немає</b>З’являться після першого відключення</div>'}</section>`;
  const pfC = (s.pf || []).filter(d => !d.demo).map((d, i) => { const obsH = s.obs && i === 1 ? Math.max(0, (s.obs - (nowTs() - nowH() * 36e5 - 864e5)) / 36e5) : 0;
    return `<div class="dh2"><b>${esc(d.label)}, ${esc(d.date.slice(8) + '.' + d.date.slice(5, 7))}</b><span class="cap">${i === 0 ? 'станом на ' + t2(nowH()) : obsH > .1 && obsH < 24 ? 'з ' + t2(obsH) + ' — початок спостережень' : ''}</span></div>${tlBars(d.plan, d.fact, d.up, i === 0 ? nowH() : null)}${cmpPl(d)}`; }).join('');
  const pf = `<section class="c"><span class="h3">Графік і факт</span>${pfC ? pfC + tlLeg().replace('ще попереду / немає даних', 'немає даних') : '<div class="nodat"><b>Даних ще немає</b>З’являться, щойно датчик почне передавати</div>'}</section>`;
  const L = s.ldays || [], obsD = s.obs ? new Date(s.obs).toLocaleDateString('sv-SE', { timeZone: 'Europe/Kyiv' }) : null;
  const wk = p === 'week' ? `<section class="c"><div class="row2"><span class="h3">По днях</span><span class="cap">години</span></div><div class="wkb">${L.map(d => { const na = !obsD || d.d < obsD; return `<div>${na ? '<span class="na"></span>' : `<s style="height:${(d.g / 1440 * 100).toFixed(1)}%"></s><i style="height:${(d.c / 1440 * 100).toFixed(1)}%"></i>`}<em>${DWU[new Date(d.d + 'T12:00:00').getDay()]}</em></div>`; }).join('')}</div>${tlLeg().replace('ще попереду / немає даних', 'даних ще немає')}</section>` : '';
  const fd = (s.feed || []).filter(e => !/генератор|заправ|розрахун|баланс|паливо|напруг|датчик|⛽|🧾/i.test(e.t)).slice(0, 8);
  const ev = `<section class="c"><span class="h3">Останні події</span>${fd.length ? fd.map(e => { const t = String(e.t || ''), ic = /з’явил|з'явил|🟢/.test(t) ? ['🟢', '#E3F4EA'] : /зникло|🔴/.test(t) ? ['🔴', '#FBE3E0'] : ['📅', '#EEF0EA']; return `<div class="evr"><span class="ic" style="background:${ic[1]}">${ic[0]}</span><div><b>${esc(t.replace(/^[🟢🔴📅]\s*/u, ''))}</b><small>${esc(String(e.b || '').replace('Працює генератор. ', 'Світла немає. ').replace('Працює генератор • ', '').replace('Міська мережа. ', '').replace('Міська мережа • ', ''))}</small></div><em>${new Date(e.ts).toLocaleDateString('uk-UA', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Kyiv' })}</em></div>`; }).join('') : '<div class="nodat"><b>Подій ще не було</b></div>'}</section>`;
  return head('Статистика', 'Світло в будинку · черга ' + esc(s.sched.group || '')) + `<div class="seg">${Object.keys(P).map(k => `<button class="${p === k ? 'on' : ''}" data-a="per" data-v="${k}">${P[k]}</button>`).join('')}</div>` + boxes + outC + pf + wk + ev;
}
function home() {
  const s = S.st; if (!s) return loading();
  const a0 = aptRow(); if (!a0) return pick();
  const m = s.mode, chip = ({ city: 'від міста', gen: 'від генератора' })[m] || 'немає живлення';
  const demo = !(a0.month || a0.today || a0.cur), nos0 = s.sensor === false;
  const dem = { cur: 4.2, today: 11.8, yesterday: 13.4, month: 212, mc: 131, mg: 81, tc: 8, tg: 3.8, yc: 8.2, yg: 5.2, pk: 8.4 }, a = demo ? Object.assign({}, a0, dem) : a0;
  if (m === 'gen' || m === 'city') S.lastNm = m;
  const nm = S.lastNm || 'city', src = S.srcSel && S.srcMode === nm ? S.srcSel : (nm === 'gen' ? 'g' : 'c'), SL = { g: 'генератор', c: 'місто', all: 'разом' }[src], CS = { all: 'усе споживання', c: 'місто', g: 'генератор' }[src];
  const part = (x, k) => src === 'all' ? x[k] : (x[({ today: ['tc', 'tg'], yesterday: ['yc', 'yg'], month: ['mc', 'mg'] })[k][src === 'g' ? 1 : 0]] || 0);
  const week0 = demo ? [9.2, 11.8, 10.4, 13.1, 12.0, 14.2, 11.8].map((v, i) => ({ d: '', v, g: i % 3 === 1 ? v * 0.4 : 0 })) : (s.week || []);
  const week = week0.map(w => src === 'all' ? w : src === 'g' ? { ...w, v: w.g, g: w.g } : { ...w, v: w.v - w.g, g: 0 });
  const dim = (() => { const [y, mo] = s.now.date.split('-'); return new Date(+y, +mo, 0).getDate(); })();
  const hs = s.apts.filter(x => !x.demo), ms = hs.map(x => part(x, 'month')).filter(x => x > 0), tot = demo ? 7800 : ms.reduce((q, x) => q + x, 0), houseAvg = demo ? 205 : (ms.length ? tot / ms.length : 0);
  const rank = demo ? 14 : hs.filter(x => part(x, 'month') > part(a, 'month')).length + 1, cnt = demo ? 38 : ms.length || hs.length;
  const pM = part(a, 'month'), share = tot ? pM / tot * 100 : 0, vs = houseAvg ? (pM / houseAvg - 1) * 100 : 0, fc = s.now.dom ? pM / s.now.dom * dim : 0;
  const avg = s.now.dom ? pM / s.now.dom : 0;
  const mt = a.mc + a.mg, cp = mt ? Math.round(a.mc / mt * 100) : 0, tf = s.sys && s.sys.tariff, amp = a.cur * 1000 / (3 * 230), dd = part(a, 'today') - part(a, 'yesterday'), ddp = part(a, 'yesterday') ? Math.round(dd / part(a, 'yesterday') * 100) : 0;
  const wmax = Math.max(1, ...week.map(w => w.v)), dmb = demo && !nos0 ? '<i class="dm">демо</i>' : '';
  const h0 = s.history[0], pmv = demo ? ({ all: 190, c: 100, g: 90 })[src] : (h0 ? (src === 'all' ? h0.gen + h0.city : src === 'g' ? h0.gen : h0.city) : 0);
  const cdAll = demo ? { lw: 12.6, y1: 13.4, y8: 11.9, c: { lw: 8.4, y1: 8.2, y8: 7.9 }, g: { lw: 4.2, y1: 5.2, y8: 4 } } : (s.cmpD || { lw: 0, y1: 0, y8: 0 }), cd = src === 'all' ? cdAll : (cdAll[src] || { lw: 0, y1: 0, y8: 0 });
  const tfv = tf || (demo ? 25 : 0), bd = [];
  if (houseAvg && (a.month || demo)) bd.push([vs <= 0 ? 'ok' : 'warn', `на ${Math.abs(Math.round(vs))}% ${vs <= 0 ? 'менше' : 'більше'} за середнє по будинку`]);
  if (pmv && fc) { const d = dpct(fc, pmv); bd.push([d <= 0 ? 'ok' : 'warn', `${d <= 0 ? '−' : '+'}${Math.abs(d)}% до минулого місяця (прогноз)`]); }
  const wT = wdn(s.now.ts), wY = wdn(s.now.ts - 864e5);
  const cmpC = `<section class="c"><div class="ch">${I('chart')}<span>Порівняння</span>${dmb}</div>
<div class="cap" style="margin:2px 0 4px">${({ all: 'Усе споживання: місто + генератор разом', c: 'Лише місто', g: 'Лише генератор' })[src]}</div>
<div class="row"><span>Сьогодні, ${esc(wT)}</span><b>${f1(part(a, 'today'))} кВт</b></div>
<div class="row"><span>${esc(wT[0].toUpperCase() + wT.slice(1))} минулого тижня</span><b>${f1(cd.lw)} кВт</b></div>
<div class="row"><span>Вчора, ${esc(wY)}</span><b>${f1(cd.y1)} кВт ${cd.y8 ? dl(cd.y1, cd.y8) : ''}</b></div>
<div class="row"><span>${esc(wY[0].toUpperCase() + wY.slice(1))} тиждень тому</span><b>${f1(cd.y8)} кВт</b></div>
<div class="row"><span>Минулий місяць</span><b>${pmv ? nf(pmv) + ' кВт' : '—'}</b></div>
<div class="row"><span>Цей місяць, прогноз</span><b>${nf(fc)} кВт ${pmv ? dl(fc, pmv) : ''}</b></div></section>`;
  const CT = s.ctar || { day: s.cityTariff || 4.32, k: 0.5, from: 23, to: 7 }, ct = CT.day, ctN = CT.day * CT.k, cMix = (c, n) => (c - n) * ct + n * ctN, hh2 = h => String(h).padStart(2, '0') + ':00', tcv = demo ? 8 : a.tc || 0, tcnv = demo ? 2.4 : a.tcn || 0, tgv = demo ? 3.8 : a.tg || 0;
  const vt = part(a, 'today'), vy = part(a, 'yesterday'), vm = part(a, 'month'), avgS = s.now.dom ? vm / s.now.dom : 0;
  const costOf = (c, g, n = 0) => src === 'all' ? cMix(c, n) + g * tfv : src === 'g' ? g * tfv : cMix(c, n), cToday = costOf(tcv, tgv, tcnv), cMonth = costOf(a.mc, a.mg, demo ? a.mc * 0.3 : a.mcn || 0);
  const tarCap = src === 'all' ? 'місто ' + f2(ct) + '/' + f2(ctN) + ' · генератор ' + f2(tfv) + ' грн/кВт' : (src === 'g' ? 'генератор ' + f2(tfv) : 'місто: день ' + f2(ct) + ' · ніч ' + f2(ctN)) + ' грн/кВт', hasCost = src === 'c' || !!tfv;
  const costC = hasCost ? `<div class="two"><div class="c mini2"><div class="ch">${I('fin', 17)}<span class="cap" style="font-size:12.5px">Вартість сьогодні</span>${dmb}</div><div class="n">≈ ${nf(cToday)} <u>грн</u></div><div class="cap">${tarCap}</div></div><div class="c mini2"><div class="ch">${I('fin', 17)}<span class="cap" style="font-size:12.5px">Вартість за місяць</span>${dmb}</div><div class="n">≈ ${nf(cMonth)} <u>грн</u></div><div class="cap">${tarCap}</div></div></div>` : '';
  const z0 = { d: 0, y: 0, w: 0, m: 0, pm: 0 }, G = demo ? { d: 3.8, y: 5.2, w: 31, m: 81, pm: 90 } : (s.gen || z0), Cc = demo ? { d: 8, y: 8.2, w: 52, m: 131, pm: 100 } : (s.cty || z0), gH = s.hours, gHr = { d: demo ? 95 : gH.day.gen, y: demo ? 150 : (gH.yd ? gH.yd.gen : 0), w: demo ? 640 : gH.week.gen, m: demo ? 1180 : gH.month.gen, pm: demo ? 1560 : gH.pm.gen };
  const cHr = { d: demo ? 385 : gH.day.city, y: demo ? 1290 : (gH.yd ? gH.yd.city : 0), w: demo ? 8400 : gH.week.city, m: demo ? 24000 : gH.month.city, pm: demo ? 28000 : (gH.pm.city || 0) };
  const CN = demo ? Object.fromEntries(Object.entries(Cc).map(([k, v]) => [k, v * 0.3])) : (s.ctyN || z0), kw = k => src === 'g' ? G[k] : src === 'c' ? Cc[k] : G[k] + Cc[k], cst = k => costOf(Cc[k], G[k], CN[k]);
  const volt = s.voltage.length ? s.voltage : [null, null, null];
  const genC = `<section class="c${src === 'g' ? ' gdk gg' : src === 'c' ? ' gdk gc' : ''}"><div class="ch">${I(src === 'g' ? 'gen' : src === 'c' ? 'meter' : 'stats')}<span>${({ g: 'Мій генератор', c: 'Моє споживання від міста', all: 'Усе моє споживання' })[src]}</span>${src === 'g' && m === 'gen' ? '<i class="on">● зараз працює</i>' : src === 'c' && m === 'city' ? '<i class="on cy">● зараз місто</i>' : ''}${dmb}</div>${[['Сьогодні', 'd'], ['Вчора', 'y'], ['7 днів', 'w'], ['Цей місяць', 'm'], ['Минулий місяць', 'pm']].map(([l, k]) => `<div class="row"><span>${l}${src === 'g' ? `<div class="cap">генератор працював ${dur(gHr[k])}</div>` : ''}${src === 'c' ? `<div class="cap">світло було ${durD(cHr[k])}</div>${Cc[k] > 0.05 ? `<div class="dnl"><span>☀ день ${f1(Cc[k] - CN[k])}</span><span>☾ ніч ${f1(CN[k])}</span></div>` : ''}` : ''}</span><b>${f1(kw(k))} кВт${hasCost ? `<div class="cap" style="text-align:right">≈ ${nf(cst(k))} грн</div>` : ''}</b></div>`).join('')}<div class="cap" style="margin-top:6px">${src === 'g' ? 'Ваше споживання від генератора. Розрахунок за тарифом ' + f2(tfv) + ' грн/кВт. Тариф береться з минулого місяця.' : src === 'c' ? 'Двозонний тариф: день ' + f2(ct) + ' · ніч ' + f2(ctN) + ' грн/кВт (ніч ' + hh2(CT.from) + '–' + hh2(CT.to) + ').' : 'Місто й генератор разом. Місто за тарифом ' + f2(ct) + ' (ніч ' + f2(ctN) + '), генератор за тарифом ' + f2(tfv) + ' грн/кВт.'}</div></section>`;
  const extra = costC + genC + `<div class="two"><div class="c mini2"><div class="ch">${I('bolt', 17)}<span class="cap" style="font-size:12.5px">Струм на фазу</span>${dmb}</div><div class="n">≈ ${f1(amp)} <u>А</u></div><div class="cap">на кожній із 3 фаз, при 230 В</div></div><div class="c mini2"><div class="ch">${I('stats', 17)}<span class="cap" style="font-size:12.5px">Пік сьогодні</span>${dmb}</div><div class="n">${a.pk ? f1(a.pk) : '—'} <u>кВт</u></div><div class="cap">${a.pk ? 'найбільше навантаження' : 'ще немає даних'}</div></div></div>
<div class="two"><div class="c mini2"><div class="ch">${I('cal', 17)}<span class="cap" style="font-size:12.5px">Прогноз на місяць</span>${dmb}</div><div class="n">≈ ${nf(fc)} <u>кВт</u></div><div class="cap">${CS} · ${nf(avg)} кВт/день</div></div><div class="c mini2"><div class="ch">${I('chart', 17)}<span class="cap" style="font-size:12.5px">До вчора</span>${dmb}</div><div class="n ${dd > 0 ? 'up' : 'dn'}">${dd > 0 ? '+' : ''}${ddp}<u style="margin-left:3px">%</u></div><div class="cap">${CS}: ${dd > 0 ? 'більше' : 'менше'}, ніж учора</div></div></div>
<section class="c"><div class="ch">${I('bolt')}<span>Напруга · зараз</span></div><div class="vt">${volt.map((x, i) => `<div><span class="ph">Фаза ${'ABC'[i]}</span><b>${x == null ? '—' : nf(x) + ' <u>В</u>'}</b></div>`).join('')}</div></section>
${s.ph ? `<section class="c cph"><div class="ch">${I('bolt')}<span>Струм квартири · зараз</span></div><div class="vt">${[0, 1, 2].map(i => `<div><span class="ph">Фаза ${'ABC'[i]}</span><b>${s.ph.a[i] == null ? '—' : f1(s.ph.a[i]) + ' <u>А</u>'}</b><span class="pk">${s.ph.k[i] == null ? '' : f2(s.ph.k[i]) + ' кВт'}</span></div>`).join('')}</div></section>` : ''}
${hrsC(s)}
${cmpC}
<section class="c"><div class="ch">${I('meter')}<span>Місто й генератор цього місяця</span>${dmb}</div><div class="split"><i style="width:${cp}%;background:var(--ok-dot)"></i><i style="width:${100 - cp}%;background:var(--gen-dot)"></i></div><div class="rd"><i class="dt" style="background:var(--ok-dot)"></i><div><b>Місто</b><div class="cap">${cp}% місяця · ≈ ${nf(cMix(a.mc, demo ? a.mc * 0.3 : a.mcn || 0))} грн</div></div><strong>${nf(a.mc)} <u>кВт</u></strong></div><div class="rd"><i class="dt" style="background:var(--gen-dot)"></i><div><b>Генератор</b><div class="cap">${100 - cp}% місяця${tf ? ' · ≈ ' + nf(a.mg * tf) + ' грн' : ''}</div></div><strong>${nf(a.mg)} <u>кВт</u></strong></div></section>
<section class="c"><div class="ch">${I('users')}<span>Ваше місце в будинку</span>${dmb}</div><div class="cap" style="margin:2px 0 6px">${({ all: 'За все споживання: місто + генератор разом', c: 'Лише за містом', g: 'Лише за генератором' })[src]}</div><div class="tri"><div><div class="cap">Місце за місяць</div><b>${rank} <u>з ${cnt}</u></b></div><div><div class="cap">Частка будинку</div><b>${f1(share)} <u>%</u></b></div><div><div class="cap">До середнього</div><b class="${vs > 0 ? 'up' : 'dn'}">${vs > 0 ? '+' : ''}${Math.round(vs)} <u>%</u></b></div></div><div class="bar"><i style="width:${Math.min(100, share * 4)}%"></i></div><div class="cap" style="margin-top:6px">Середнє по будинку ${nf(houseAvg)} кВт за місяць</div></section>
<section class="c"><div class="ch">${I('chart')}<span>Останні 7 днів</span>${dmb}<span class="cap" style="margin-left:auto">${src === 'all' ? 'місто + генератор' : SL}, кВт</span></div><div class="wk">${week.map(w => `<div><b>${f1(w.v)}</b><span style="height:${Math.max(4, w.v / wmax * 70)}px"><i style="height:${w.v ? Math.round(w.g / w.v * 100) : 0}%"></i></span><em>${esc(w.d)}</em></div>`).join('')}</div><div class="cap" style="margin-top:8px"><i class="lg" style="background:var(--ok-dot)"></i>місто <i class="lg" style="background:var(--gen-dot);margin-left:10px"></i>генератор</div></section>`;
  return head('Моя квартира', sub()) + (a0.demo ? '<div class="note" style="margin:10px 0">Демо-акаунт 0/0: дані симулюються кожні 5 с і ніде не враховуються.</div>' : '') + statusCard() + (demo && !nos0 ? '<div class="note" style="margin:10px 0">Датчики ще не підключені: на сторінці показано приклад даних.</div>' : '') +
    nosW(`<a class="c cur" href="#all"><div class="ch">${I('bolt')}<span>Поточне споживання</span></div><div class="cfl"><div class="big">${f2(a.cur)} <u>кВт</u></div>${flowAnim(m, a.cur)}</div><div class="cpr"><span class="pill">${chip}</span>${s.sess && s.sess.m === m ? `<span class="ses"><b>${f2(s.sess.kwh)} кВт</b> · за ${durD((nowTs() - (s.sess.since || s.since)) / 6e4)}</span>` : ''}</div>${chev}</a>`, nos0, 'Дані з вашого датчика з’являться тут') +
`<div class="seg" style="margin:10px 0 2px">${[['g', 'Генератор'], ['c', 'Місто'], ['all', 'Разом']].map(([k, l]) => `<button class="${src === k ? 'on' : ''}" data-a="src" data-v="${k}">${l}</button>`).join('')}</div>` +
nosW(`<div class="two"><a class="c mini" href="#stats" data-a="per" data-v="day"><div class="ch">${I('cal', 17)}<span class="cap" style="font-size:12.5px">Сьогодні · ${SL}</span></div><div class="n">${fk(vt)} <u>кВт</u></div><div class="cap">учора ${fk(vy)} кВт</div>${chev}</a><a class="c mini" href="#stats" data-a="per" data-v="month"><div class="ch">${I('cal', 17)}<span class="cap" style="font-size:12.5px">Місяць · ${SL}</span></div><div class="n">${fk(vm)} <u>кВт</u></div><div class="cap">≈ ${nf(avgS)} кВт/день</div>${chev}</a></div>
${extra}
<section class="c"><div class="ch">${I('meter')}<span>Покази лічильника</span></div><div class="rd"><i class="dt" style="background:var(--ok-dot)"></i><div><b>Місто · день (T1)</b><div class="cap">за весь час</div></div><strong>${nf(a.cityD != null ? a.cityD : a.city)} <u>кВт</u></strong></div><div class="rd"><i class="dt" style="background:var(--cityq)"></i><div><b>Місто · ніч (T2)</b><div class="cap">за весь час</div></div><strong>${nf(a.cityN || 0)} <u>кВт</u></strong></div><div class="rd"><i class="dt" style="background:var(--gen-dot)"></i><div><b>Генератор</b><div class="cap">за весь час</div></div><strong>${nf(a.gen)} <u>кВт</u></strong></div>${mlogH(s.mlog)}</section>
${vjournal(s)}`, nos0) +
pushCard();
}
function vjournal(s) {
  const KN = { sag: 'Просадка', swell: 'Перенапруга', loss: 'Пропала фаза' }, L = s.avlog || [];
  const rows = L.length ? L.map(v => `<div class="row"><span class="rl"><i class="dt" style="background:${v.k === 'loss' ? 'var(--red)' : v.k === 'swell' ? 'var(--gen-dot)' : 'var(--ok-dot)'}"></i><span>${KN[v.k]}${v.ph ? ' · фаза ' + esc(v.ph) : ''}${v.k === 'loss' ? '' : ' · ' + nf(v.v) + ' В'}<div class="cap">${v.src === 'generator' ? 'генератор' : 'місто'} · ${v.e ? durD((v.e - v.s) / 6e4 < 1 ? 1 : (v.e - v.s) / 6e4) : 'триває'}</div></span></span><span class="cap">${dmH(v.s)}</span></div>`).join('') : '<div class="cap" style="padding:6px 0">Подій не було</div>';
  return `<section class="c"><div class="ch">${I('bolt')}<span>Журнал напруги</span></div><div class="cap" style="margin:2px 0 4px">Норма 207–253 В. Записуються просадки, стрибки й зникнення фази у вашій квартирі.</div>${rows}</section>`;
}
function all() {
  const s = S.st; if (!s) return loading();
  const h = s.house, gm = s.mode === 'gen', cw = v => gm ? f2(v) + ' кВт' : '—', rows = s.apts.slice().sort((p, q) => (q.a === S.apt) - (p.a === S.apt)).map(x => { const own = x.a === S.apt;
    return `<div class="c rw${own ? ' own' : ''}"><div><b>Кв. ${esc(x.a)}${own ? '<em>ви</em>' : ''}</b><div class="cap">${x.sn === false ? 'немає датчика' : `сьогодні ${fk(x.tg)} · цей місяць ${nf(x.mg)} кВт`}</div></div><div class="r"><div class="cap">поточне</div><b>${cw(x.cur)}</b></div></div>`; }).join('');
  const act = s.apts.filter(x => x.mg > 0 && !x.demo), mk5 = (t, ic, l) => `<section class="c"><div class="ch">${I(ic)}<span>${t}</span></div>${l.map((x, i) => `<div class="row${x.a === S.apt ? ' me' : ''}"><span class="rl"><i class="no">${i + 1}</i>Кв. ${esc(x.a)}${x.a === S.apt ? ' <em class="you">ви</em>' : ''}</span><b>${nf(x.mg)} кВт</b></div>`).join('')}</section>`;
  const rating = act.length >= 6 ? mk5('Топ-5 споживачів генератора за місяць', 'bolt', act.slice().sort((p, q) => q.mg - p.mg).slice(0, 5)) + mk5('Топ-5 найекономніших на генераторі', 'drop', act.slice().sort((p, q) => p.mg - q.mg).slice(0, 5)) : '<div class="note">Рейтинг з’явиться, коли датчики квартир передаватимуть дані про генератор.</div>';
  return head('Усі квартири', `${s.apts.filter(x => !x.demo).length} квартир · лише генератор`) + statusCard() + nosW(rating +
    `<section class="c cur"><div class="ch">${I('users')}<span>Увесь будинок · генератор</span></div><div class="tri"><div><div class="cap">Поточне</div><b>${gm ? f2(h.cur) : '—'} <u>${gm ? 'кВт' : ''}</u></b></div><div><div class="cap">За сьогодні</div><b>${nf(h.tg)} <u>кВт</u></b></div><div><div class="cap">Цього місяця</div><b>${nf(h.mg)} <u>кВт</u></b></div></div><div class="ld"><div class="top"><span class="cap">Завантаження генератора · ${nf(s.genNom || 260)} кВт</span><b>${h.load}%</b></div><div class="bar"><i style="width:${h.load}%"></i></div></div></section>${rows || '<div class="note">Квартир ще немає.</div>'}<div class="cap" style="margin:8px 2px 0">На цій сторінці показано лише споживання від генератора. Поточна потужність — коли працює генератор.</div>`, s.sensors === 0, 'Датчики квартир ще не підключені');
}

function sys() {
  const s = S.st; if (!s) return loading(); const y = s.sys, on = s.mode === 'city' || s.mode === 'gen', act = y.src;
  const gm = s.mode === 'gen', cityNote = s.mode === 'city' ? 'працює місто' : 'генератор не працює', dm = f => f ? '<i class="dm">демо</i>' : '';
  const node = (k, l, ic) => `<div class="fn${on && act === k ? ' on ' + k : ''}"><span>${I(ic, 22)}</span><b>${l}</b><em>${k === 'gen' && gm ? f1(y.p) + ' кВт' : '—'}</em></div>`;
  const flow = `<section class="c"><div class="ch">${I('bolt')}<span>Енергопотік</span>${dm(y.demo)}</div><div class="fl">${node('city', 'Місто', 'pylon')}<span class="ar${on && act === 'city' ? ' on' : ''}"></span><div class="fn hs"><span>${I('home', 22)}</span><b>Будинок</b><em>${gm ? f1(y.p) + ' кВт' : '—'}</em></div><span class="ar r${on && act === 'gen' ? ' on' : ''}"></span>${node('gen', 'Генератор', 'gen')}</div>
<div class="ld"><div class="top"><span class="cap">Завантаження генератора · ${nf(y.capKw)} кВт</span><b>${gm ? y.loadPct + '%' : '—'}</b></div><div class="bar"><i style="width:${gm ? Math.min(100, y.loadPct) : 0}%"></i></div></div></section>`;
  const tot = y.phases.reduce((q, x) => q + x.a, 0);
  const ph = `<section class="c"><div class="ch">${I('stats')}<span>Фази · генератор</span>${dm(y.demo)}</div><div class="phs">${y.phases.map((x, i) => `<div class="pc"><div class="lh"><span class="cap">L${i + 1}</span></div><b class="vv">${gm ? f2(x.kw) + '<u> кВт</u>' : '—'}</b><div class="pl">${gm ? `<b>${f1(x.a)}<u> А</u></b><i>${x.kpct}%</i>` : '<span class="cap">—</span>'}</div></div>`).join('')}</div>
${[['Середній струм', gm ? f1(tot / 3) + ' А · ' + f2(y.phases.reduce((q, x) => q + x.kw, 0) / 3) + ' кВт' : '—'], ['cos φ', !gm || y.pf == null ? '—' : f2(y.pf)]].map(r => `<div class="row"><span>${r[0]}</span><b>${r[1]}</b></div>`).join('')}${gm ? '' : `<div class="cap" style="margin-top:6px">${cityNote}</div>`}</section>`;
  const now = s.now.ts, cpS = S.cp, dmx = dm(y.hDemo);
  const segC = `<div class="seg" style="margin:8px 0 4px">${[['day', 'Доба'], ['cmp', 'Вчора'], ['week', 'Тиждень'], ['month', 'Місяць']].map(([k, l]) => `<button class="${k === cpS ? 'on' : ''}" data-a="cp" data-v="${k}">${l}</button>`).join('')}</div>`;
  const stat3 = pv => `<div class="tri"><div><div class="cap">Максимум</div><b>${f1(pv.length ? Math.max(...pv) : 0)} <u>кВт</u></b></div><div><div class="cap">Середнє</div><b>${f1(pv.length ? pv.reduce((q, x) => q + x, 0) / pv.length : 0)} <u>кВт</u></b></div><div><div class="cap">Мінімум</div><b>${f1(pv.length ? Math.min(...pv) : 0)} <u>кВт</u></b></div></div>`;
  const axis = (labs) => labs.map(([x, t, an]) => `<text x="${x}" y="115" font-size="8.5" fill="var(--mu)" text-anchor="${an || 'middle'}">${t}</text>`).join('');
  const nice = v => [5, 10, 20, 30, 40, 60, 80, 100, 150, 200, 300, 500].find(x => x >= v) || Math.ceil(v / 100) * 100;
  const grid = mx => [0.5, 1].map(f => `<path d="M10 ${(100 - f * 90).toFixed(1)}H310" stroke="var(--line)" stroke-dasharray="2 3"/><text x="10" y="${(98 - f * 90).toFixed(1)}" font-size="8.5" fill="var(--mu)" stroke="var(--card)" stroke-width="3" paint-order="stroke">${Math.round(mx * f)} кВт</text>`).join('') + '<path d="M10 100H310" stroke="var(--line)"/>';
  let svg = '', body = '', leg = '<i class="lg" style="background:var(--gen-dot)"></i>лише час роботи генератора, весь будинок';
  const bars = (arr, lab, valLab) => { const vals = arr.filter(x => x.p != null).map(x => x.p), mx = nice(Math.max(1, ...vals) * 1.15), bw = 300 / arr.length; return grid(mx) + arr.map((m, i) => { if (m.p == null) return ''; const h = m.p / mx * 90, x = 10 + i * bw; return `<rect x="${(x + bw * 0.15).toFixed(1)}" y="${(100 - h).toFixed(1)}" width="${(bw * 0.7).toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="var(--gen-dot)" opacity=".85"/>${valLab ? `<text x="${(x + bw / 2).toFixed(1)}" y="${(97 - h).toFixed(1)}" font-size="8.5" font-weight="700" fill="var(--tx)" text-anchor="middle">${Math.round(m.p)}</text>` : ''}${lab(m, i, x + bw / 2)}`; }).join(''); };
  if (cpS === 'day') {
    const H = y.hist, t0 = now - 864e5, mx = nice(Math.max(1, ...H.map(h => h.p))), X = t => 10 + (t - t0) / 864e5 * 300, Y = p => 100 - p / mx * 90;
    let bands = '', line = '';
    H.forEach((h, i) => { const n = H[i + 1], pv = H[i - 1], x1 = X(h.t), jn = n && n.t - h.t <= 11 * 6e4, x2 = jn ? X(n.t) : (!n && gm ? X(now) : x1 + 1.1); bands += `<rect x="${x1.toFixed(1)}" y="8" width="${Math.max(0, x2 - x1 + 0.6).toFixed(1)}" height="92" fill="var(--gen-dot)" opacity=".18"/>`; line += (pv && h.t - pv.t <= 11 * 6e4 ? 'L' : 'M') + x1.toFixed(1) + ' ' + Y(h.p).toFixed(1); });
    svg = bands + grid(mx) + `<path d="${line}" fill="none" stroke="var(--tx)" stroke-width="1.6" stroke-linejoin="round"/>` + axis([0, 6, 12, 18, 24].map((h, i) => [10 + i * 75, i === 4 ? 'зараз' : '−' + (24 - h) + ' г', i === 0 ? 'start' : i === 4 ? 'end' : 'middle']));
    body = stat3(H.map(h => h.p)); leg += ' · лінія — потужність, кВт';
  } else if (cpS === 'cmp') {
    const T = y.cmp.t, Yd = y.cmp.y, mx = nice(Math.max(1, ...T.map(p => p[1]), ...Yd.map(p => p[1]))), X = h => 10 + h / 24 * 300, Yy = p => 100 - p / mx * 90, path = L => L.map((p, i) => (i && p[0] - L[i - 1][0] <= 0.2 ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Yy(p[1]).toFixed(1)).join('');
    const last = T.length ? T[T.length - 1] : null;
    svg = grid(mx) + `<path d="${path(Yd)}" fill="none" stroke="var(--mu)" stroke-width="1.6" stroke-dasharray="4 3" stroke-linejoin="round"/><path d="${path(T)}" fill="none" stroke="var(--tx)" stroke-width="2.2" stroke-linejoin="round"/>${last ? `<circle cx="${X(last[0]).toFixed(1)}" cy="${Yy(last[1]).toFixed(1)}" r="3.5" fill="var(--tx)"/>` : ''}` + axis([0, 6, 12, 18, 24].map((h, i) => [10 + i * 75, h + ':00', i === 0 ? 'start' : i === 4 ? 'end' : 'middle']));
    const hc = T.length ? T[T.length - 1][0] : 0, avT = T.length ? T.reduce((q, p) => q + p[1], 0) / T.length : 0, yy = Yd.filter(p => p[0] <= hc), avY = yy.length ? yy.reduce((q, p) => q + p[1], 0) / yy.length : 0;
    body = `<div class="tri"><div><div class="cap">Сьогодні, середнє</div><b>${f1(avT)} <u>кВт</u></b></div><div><div class="cap">Вчора до цієї години</div><b>${f1(avY)} <u>кВт</u></b></div><div><div class="cap">Різниця</div><b>${avY ? dl(avT, avY) : '—'}</b></div></div>`;
    leg = '<i class="lg" style="background:var(--tx)"></i>сьогодні (суцільна) <i class="lg" style="background:var(--mu);margin-left:10px"></i>вчора (пунктир), кВт';
  } else if (cpS === 'week') {
    const W = y.wk, vals = W.filter(x => x.p != null).map(x => x.p);
    svg = bars(W, (m, i, cx) => `<text x="${cx.toFixed(1)}" y="115" font-size="9" fill="var(--mu)" text-anchor="middle">${i === 6 ? 'сьогодні' : m.d}</text>`, true);
    body = stat3(vals); leg = 'Середня потужність за кожну добу, кВт';
  } else {
    const M = y.mo, vals = M.filter(m => m.p != null).map(m => m.p);
    svg = bars(M, (m, i, cx) => (i === 0 || i === 14 || i === 29) ? `<text x="${cx.toFixed(1)}" y="115" font-size="8.5" fill="var(--mu)" text-anchor="${i === 0 ? 'start' : i === 29 ? 'end' : 'middle'}">${i === 29 ? 'сьогодні' : m.d}</text>` : '', false);
    body = stat3(vals); leg = 'Середня потужність за кожну добу, кВт';
  }
  const chart = `<section class="c"><div class="ch">${I('clock')}<span>Потужність · генератор</span>${dmx}</div>${segC}<svg viewBox="0 0 320 118" class="gr" role="img" aria-label="Графік потужності">${svg}</svg>${body}<div class="cap" style="margin-top:8px">${leg}</div></section>`;
  const g = y.gh, gmx = Math.max(1, ...g.days.map(x => x.min)), gH = s.hours;
  const gen = `<section class="c"><div class="ch">${I('gen')}<span>Робота генератора</span>${dm(g.demo)}</div><div class="wk">${g.days.map(x => `<div><b>${x.min ? f1(x.min / 60) : '0'}</b><span style="height:${Math.max(4, x.min / gmx * 70)}px"><i style="height:100%"></i></span><em>${esc(x.d)}</em></div>`).join('')}</div><div class="cap" style="margin:8px 0 4px">годин за добу, останні 7 днів</div>
${[['Моточаси генератора, загалом', g.meter ? (g.meter.min != null ? dur(g.meter.min) : nf(g.meter.cur) + ' год') : '—']].concat(s.fuel && s.fuel.has ? [['Після заправки відпрацював', dur(s.fuel.run)], ['До заправки', s.fuel.left ? '≈ ' + dur(s.fuel.left) : 'пора заправляти']] : []).concat([['Сьогодні', dur(g.demo ? 95 : gH.day.gen)], ['Цього місяця', dur(g.demo ? 1180 : gH.month.gen)], ['Моточаси, ' + (g.last ? g.last.title.toLowerCase() : 'минулий місяць'), g.last ? nf(g.last.v) + ' год' : '—'], ['Моточаси в розрахунках', g.all ? nf(g.all) + ' год' : '—']]).map(r => `<div class="row"><span>${r[0]}</span><b>${r[1]}</b></div>`).join('')}<div class="cap" style="margin-top:6px">${g.meter ? 'Показання на панелі генератора: ' + nf(g.meter.v) + ' год (знято ' + dmH(g.meter.ts).slice(0, 5) + '), далі додаються моточаси за датчиками.' : 'Показання панелі генератора вносить адміністратор.'}</div></section>`;
  const e = y.en, t = y.tariff, gt = t ? ' · ≈ ' + nf(e.dg * t) + ' грн' : '';
  const rows = [['Сьогодні, генератор', nf(e.dg) + ' кВт' + gt], ['За місяць, генератор', nf(e.mg) + ' кВт' + (t ? ' · ≈ ' + nf(e.mg * t) + ' грн' : '')], ['За весь час, генератор', nf(e.ag) + ' кВт']];
  const mx2 = [['Тариф генератора', t ? f2(t) + ' грн/кВт' : '—']].concat(y.fuel ? [['Витрата палива', f1(y.fuel.lph) + ' л/мотогод'], ['Ціна літра', f2(y.fuel.price) + ' грн']] : []);
  const acc = `<section class="c"><div class="ch">${I('fin')}<span>Обліки</span>${dm(y.enDemo)}</div>${rows.concat(mx2).map(r => `<div class="row"><span>${r[0]}</span><b>${r[1]}</b></div>`).join('')}<div class="cap" style="margin-top:8px">Вартість орієнтовна: кВт × кінцевий тариф останнього розрахунку.</div></section>`;
  const nosS = s.sensors === 0; return head('Енергія', 'Стан вводу та споживання') + statusCard() + nosW(flow + ph + chart, nosS, 'Датчики квартир ще не підключені') + gen + nosW(acc, nosS, 'Датчики квартир ще не підключені');
}
function stats() {
  const s = S.st; if (!s) return loading();
  const p = S.per, H = s.hours[p], tot = H.city + H.gen, cp = tot ? Math.round(H.city / tot * 100) : 0, gp = tot ? 100 - cp : 0;
  const seg = [['day', 'День'], ['week', 'Тиждень'], ['month', 'Місяць'], ['year', 'Рік'], ['all', 'Всього']].map(([k, l]) => `<button class="${k === p ? 'on' : ''}" data-a="per" data-v="${k}">${l}</button>`).join('');
  const box = (l, v, pc, col, cls, ic) => `<section class="c"><div class="ch" style="--ic:${col}">${I(ic)}<span class="cap" style="font-size:12.5px">${l}</span></div><div class="n ${cls}">${durD(v)}</div><div class="bar"><i style="width:${pc}%;background:${col}"></i></div><div class="cap" style="margin-top:6px">${pc}% від ${dur(tot)}</div></section>`;
  let fuel; const D = s.month;
  if (p === 'day' || p === 'week') fuel = '<div class="note">За день і тиждень паливо, гроші та вартість кВт не рахуються: вони з’являються після закриття місяця.</div>';
  else if (!D) fuel = '<div class="note">Паливо, гроші та вартість кВт з’являться, коли буде закрито перший місяць.</div>';
  else {
    const kw = D.kwh ? nf(D.kwh) + ' кВт' : '—', fr = [['Моточаси', nf(D.moto) + ' год'], ['Вироблено для квартир', kw], ['Паливо витрачено', nf(D.fuelL) + ' л'], ['Середня ціна літра', f2(D.price) + ' грн'], ['Витрачено на паливо', nf(D.fuelCost) + ' грн'], ['Вартість 1 кВт (тариф)', f2(D.final) + ' грн/кВт'], ['Інші витрати, усього', nf(D.otherAll || 0) + ' грн'], ['Інші витрати на квартиру', nf(D.otherApt || 0) + ' грн']],
      tr = [['Середнє навантаження', D.avgKw ? f2(D.avgKw) + ' кВт' : '—'], ['Витрата за годину', f2(D.lph || D.fuelL / D.moto) + ' л/год'], ['Витрата палива на 1 кВт', D.lpk ? D.lpk.toFixed(3).replace('.', ',') + ' л' : '—']];
    fuel = `<section class="c"><div class="top"><div class="ch">${I('drop')}<span>Паливо та вартість</span></div><span class="chip">${esc(D.title.split(' ')[0])} · закрито</span></div>${fr.map(r => `<div class="row"><span>${r[0]}</span><b>${r[1]}</b></div>`).join('')}<div class="sub">Показники роботи</div>${tr.map(r => `<div class="row rs"><span>${r[0]}</span><b>${r[1]}</b></div>`).join('')}</section><div class="note">Новий місяць триває: паливо, гроші та вартість кВт з’являться, коли його буде закрито.</div>`;
  }
  const fd = (s.feed || []).filter(e => !s.nogen || !/генератор|заправ|розрахун|баланс|паливо|напруг|⛽|🧾/i.test(e.t)).map(e => s.nogen ? { ...e, b: String(e.b || '').replace('Працює генератор. ', 'Світла немає. ').replace('Працює генератор • ', '').replace('Міська мережа. ', '').replace('Міська мережа • ', '') } : e), fn = S.feedN || 10, ev = fd.length ? fd.slice(0, fn).map(e => `<div class="row fe"><span class="rl"><span><b>${esc(e.t)}</b><span class="cap" style="display:block">${esc(e.b)}</span></span></span><span class="cap">${dmH(e.ts)}</span></div>`).join('') + (fd.length > fn ? `<div class="btns"><button class="btn alt" data-a="fmore">Показати ще (${Math.min(10, fd.length - fn)})</button></div>` : '') : '<div class="cap" style="padding:8px 0">Подій ще не було.</div>';
  const od = s.outs.demo, dd0 = { day: 1, week: 7, month: 30, year: 365, all: 365 }[p], O = od ? { n: Math.max(1, Math.round(dd0 * 1.1)), avg: 105, mxO: 270, mxL: 540 } : s.outs[p], dmb = od ? '<i class="dm">демо</i>' : '';
  const outC = `<section class="c"><div class="ch">${I('clock')}<span>Відключення</span>${dmb}</div><div class="two" style="margin-top:8px"><div><div class="cap">Кількість</div><b class="n">${O.n}</b></div><div><div class="cap">Середня тривалість</div><b class="n">${O.n ? durD(O.avg) : '—'}</b></div></div><div class="two" style="margin-top:12px"><div><div class="cap">Найдовше без світла</div><b class="n">${O.n ? durD(O.mxO) : '—'}</b></div><div><div class="cap">Найдовше зі світлом</div><b class="n">${O.mxL ? durD(O.mxL) : '—'}</b></div></div></section>`;
  const F = s.fin || { pay: [], cmp: [] }, pm = F.pay.slice().reverse().find(x => x.pay != null), lastP = F.pay[F.pay.length - 1];
  const moneyC = pm ? `<section class="c"><div class="ch">${I('fin')}<span>Гроші · ${esc(pm.title)}</span></div>${[['Внесено жильцями', nf(pm.pay) + ' грн'], ['Витрачено на паливо', nf(pm.fuel) + ' грн'], ['Інші витрати', nf(pm.other) + ' грн'], ['Різниця', nf(pm.pay - pm.fuel - pm.other) + ' грн']].map(r => `<div class="row"><span>${r[0]}</span><b>${r[1]}</b></div>`).join('')}<div class="cap" style="margin-top:8px">Внесено — це зростання балансів між розрахунком і наступним документом з балансами.${lastP && lastP.pay == null ? ' Для ' + esc(lastP.title.toLowerCase()) + ' ще немає наступного документа.' : ''}</div></section>` : '<div class="note">Внески жильців з’являться, коли буде завантажено наступний документ балансів після розрахунку.</div>';
  const CM = F.cmp.slice().reverse(), cmpC = CM.length ? `<section class="c"><div class="ch">${I('chart')}<span>Порівняння місяців</span></div>${CM.map((m, i) => { const q = CM[i + 1], d = (a, b) => (q ? ' ' + dl(a, b) : ''); return `<div class="mrow"><b>${esc(m.title)}</b><div class="cap">${nf(m.c)} кВт${d(m.c, q && q.c)} · паливо ${nf(m.fuelCost)} грн${d(m.fuelCost, q && q.fuelCost)} · ${nf(m.moto)} мотогод${d(m.moto, q && q.moto)} · ${f2(m.final)} грн/кВт${d(m.final, q && q.final)}</div></div>`; }).join('')}</section>` : '';
  const pfBar = (d, kind) => { const W = h => (h / 24 * 100).toFixed(2) + '%', seg = (x, y, c, o) => `<i style="left:${W(x)};width:${W(Math.max(0, y - x))};background:${c};${o ? 'opacity:' + o : ''}"></i>`;
    let h = ''; if (kind === 'plan') { h = seg(0, 24, 'var(--ok-dot)', '.85') + (d.plan || []).map(z => seg(z[0], z[1], 'var(--gen-dot)')).join(''); }
    else { h = d.fact.map(z => seg(z[0], z[1], z[2] === 'c' ? 'var(--ok-dot)' : 'var(--gen-dot)', z[2] === 'c' ? '.85' : '')).join(''); }
    return `<div class="pfb">${h}${d.up < 24 ? `<u style="left:${W(d.up)}"></u>` : ''}</div>`; };
  const pfDays = (s.pf || []).filter(d => (d.plan && d.plan.length) || d.fact.length), pfCard = pfDays.length ? `<section class="c"><div class="ch pfhd">${I('clock', 15)}<span>Світло: графік і факт</span>${s.mode === 'city' || s.mode === 'gen' ? `<i class="pfnow ${s.mode}"><b></b>зараз ${s.mode === 'gen' ? (s.nogen ? 'немає світла' : 'генератор') : (s.nogen ? 'є світло' : 'місто')}</i>` : ''}${pfDays.some(d => d.demo) ? '<i class="dm">демо</i>' : ''}</div>${pfDays.map(d => { const part = d.up < 24, pHas = !!d.plan, pOff = part ? d.pOutU : d.pOut, pOn = Math.max(0, Math.round(d.up * 60) - pOff), diff = Math.round(d.fc - pOn), nowT = (() => { const m = Math.round(d.up * 60); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); })();
    return `<div class="pfd"><div class="pft"><b>${d.label}</b><span class="cap">${d.date.slice(8)}.${d.date.slice(5, 7)}${part ? ' · станом на ' + nowT : ''}</span></div>${pHas && d.up > 0.05 ? `<div class="pfdf ${Math.abs(diff) < 3 ? 'eq' : diff > 0 ? 'ok' : 'bad'}">${Math.abs(diff) < 3 ? 'Збігається з графіком' : diff > 0 ? `+${dur(diff)} світла більше, ніж за графіком` : `−${dur(-diff)} світла менше, ніж за графіком`}</div>` : ''}<div class="pfg"><div class="pfk">${pHas ? `<div class="pfh">За графіком</div><div class="pfn ok">${dur(pOn)}</div><div class="pfs ok">зі світлом</div><div class="pfn2 gn">${dur(pOff)}</div><div class="pfs gn">без світла</div>` : '<div class="pfh">За графіком</div><div class="pfs">графік невідомий</div>'}</div><div class="pfk"><div class="pfh">По факту</div><div class="pfn ok">${dur(d.fc)}</div><div class="pfs ok">зі світлом</div><div class="pfn2 gn">${dur(d.fg)}</div><div class="pfs gn">без світла</div></div></div>${pHas ? `<div class="pfbw"><span class="cap">графік</span>${pfBar(d, 'plan')}</div>` : ''}<div class="pfbw"><span class="cap">факт</span>${pfBar(d, 'fact')}</div>${part && pHas ? `<div class="cap" style="margin-top:6px">Увесь день за графіком: зі світлом ${dur(1440 - d.pOut)} · без світла ${dur(d.pOut)}</div>` : ''}</div>`; }).join('')}<div class="cap" style="margin-top:6px"><i class="lg" style="background:var(--ok-dot)"></i>є світло <i class="lg" style="background:var(--gen-dot);margin-left:10px"></i>немає світла</div></section>` : '';
  return head('Статистика', 'Будинок') + `<div class="seg">${seg}</div><div class="two">${s.nogen ? box('Світло є', H.city, cp, 'var(--ok-dot)', 'ok', 'pylon') + box('Світла немає', H.gen, gp, 'var(--red,#C42F27)', 'bd', 'pylon') : box('Міське світло', H.city, cp, 'var(--ok-dot)', 'ok', 'pylon') + box('Генератор', H.gen, gp, 'var(--gen-dot)', 'gn', 'gen')}</div>${outC}${pfCard}${s.nogen ? '' : fuel + moneyC + cmpC}<section class="c"><div class="ch">${I('clock')}<span>Останні події</span></div>${ev}</section>`;
}
function finExtra() {
  const F = S.fin, H = F.hist || [], br = F.br; let out = '';
  const K = F.calc;
  if (K) out += `<section class="c"><div class="ch">${I('gen')}<span>Розрахунок · ${esc(K.title)}</span></div>${[['Моточаси', nf(K.moto) + ' год'], ['Паливо', nf(K.fuelL) + ' л · ' + nf(K.fuelCost) + ' грн'], ['Ціна літра', f2(K.price) + ' грн'], ['Спожито генератора за місяць', K.kwh ? nf(K.kwh) + ' кВт' : '—'], ['Вартість 1 кВт (тариф)', f2(K.final) + ' грн/кВт'], ['Витрата палива', f2(K.lph) + ' л/год' + (K.lpk ? ' · ' + K.lpk.toFixed(3).replace('.', ',') + ' л/кВт' : '')], ['Середнє навантаження', K.avgKw ? f2(K.avgKw) + ' кВт' : '—'], ['Інші витрати на квартиру', nf(K.otherApt || 0) + ' грн']].map(r => `<div class="row"><span>${r[0]}</span><b>${r[1]}</b></div>`).join('')}</section>`;
  if (H.length) {
    const pmx = Math.max(0, ...H.map(h => h.b)), nmx = Math.max(0, ...H.map(h => -h.b)), tot = Math.max(1, pmx + nmx), w = 300 / H.length, sc = 76 / tot, base = 20 + pmx * sc + (nmx ? 0 : 0);
    out += `<section class="c"><div class="ch">${I('chart')}<span>Баланс по місяцях</span></div><svg viewBox="0 0 320 130" class="gr" role="img" aria-label="Баланс по місяцях"><path d="M10 ${base}H310" stroke="var(--line)"/>${H.map((h, i) => { const hh = Math.max(2, Math.abs(h.b) * sc), x = 10 + i * w + w * 0.18, bw = w * 0.64, neg = h.b < 0, lab = h.end ? 'після' : h.title.slice(0, 3); return `<rect x="${x.toFixed(1)}" y="${neg ? base : (base - hh).toFixed(1)}" width="${bw.toFixed(1)}" height="${hh.toFixed(1)}" rx="3" fill="${neg ? 'var(--red)' : 'var(--ok-dot)'}" opacity="${h.end ? '.45' : '.85'}"/><text x="${(x + bw / 2).toFixed(1)}" y="${neg ? (base + hh + 10).toFixed(1) : (base - hh - 4).toFixed(1)}" font-size="8.5" font-weight="700" fill="var(--tx)" text-anchor="middle">${(h.b / 1000).toFixed(1).replace('.', ',')}к</text><text x="${(x + bw / 2).toFixed(1)}" y="124" font-size="8.5" fill="var(--mu)" text-anchor="middle">${esc(lab)}</text>`; }).join('')}</svg><div class="cap">Баланс на початок кожного місяця, грн${H.some(h => h.end) ? '; світла смуга — після розрахунку' : ''}.</div></section>`;
  }
  const HX = H.filter(h => !h.bal && !h.end && h.t != null);
  if (HX.length) { const mx = Math.max(1, ...HX.map(h => h.t)), last = HX[HX.length - 1], avg = HX.reduce((q, h) => q + h.t, 0) / HX.length;
    out += `<section class="c"><div class="ch">${I('fin')}<span>Витрати по місяцях</span></div><div class="cap" style="margin:4px 0 10px">Нараховано за електроенергію та інші витрати${HX.length > 1 ? ` · у середньому <b>${nf(avg)} грн</b>` : ''}</div>
<svg viewBox="0 0 320 130" class="gr" role="img" aria-label="Витрати по місяцях"><path d="M10 96H310" stroke="var(--line)"/>${HX.map((h, i) => { const w = 300 / Math.max(H.length, HX.length), x = 10 + i * w + w * 0.18, bw = w * 0.64, hh = Math.max(2, h.t / mx * 76); return `<rect x="${x.toFixed(1)}" y="${(96 - hh).toFixed(1)}" width="${bw.toFixed(1)}" height="${hh.toFixed(1)}" rx="3" fill="var(--red)" opacity="${h === last ? '.6' : '.38'}"/><text x="${(x + bw / 2).toFixed(1)}" y="${(96 - hh - 4).toFixed(1)}" font-size="8.5" font-weight="700" fill="var(--tx)" text-anchor="middle">${(h.t / 1000).toFixed(1).replace('.', ',')}к</text><text x="${(x + bw / 2).toFixed(1)}" y="124" font-size="8.5" fill="var(--mu)" text-anchor="middle">${esc(h.title.slice(0, 3))}</text>`; }).join('')}</svg>
${HX.slice().reverse().map(h => `<div class="rd xr"><div><b>${esc(h.title)}</b><div class="cap">${h.c ? nf(h.c) + ' кВт · ' : ''}світло ${nf(h.m)} грн${h.o ? ' · інше ' + nf(h.o) + ' грн' : ''}</div></div><strong>${nf(h.t)} <u>грн</u></strong></div>`).join('')}</section>`; }
  if (br && br.t > 0) {
    const P3 = [['За електроенергію', br.el + br.idle, 'var(--ok-dot)'], ['Інші витрати', br.o, 'var(--mu)']], tt = P3.reduce((q, x) => q + x[1], 0) || 1;
    out += `<section class="c"><div class="ch">${I('fin')}<span>Розбивка · ${esc(br.title)}</span></div><div class="split">${P3.map(x => `<i style="width:${x[1] / tt * 100}%;background:${x[2]}"></i>`).join('')}</div>${P3.map(x => `<div class="rd"><i class="dt" style="background:${x[2]}"></i><div><b>${x[0]}</b><div class="cap">${Math.round(x[1] / tt * 100)}%</div></div><strong>${nf(x[1])} <u>грн</u></strong></div>`).join('')}<div class="row"><span>Усього</span><b>${nf(br.t)} грн</b></div></section>`;
  }
  return out;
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
<section class="c">${[['Показання на початок ' + D.mg, nf(a.s) + ' кВт']].concat(a.c > 0 ? [['Спожито з початку місяця', nf(a.c) + ' кВт']] : []).map(r => `<div class="row"><span>${esc(r[0])}</span><b>${r[1]}</b></div>`).join('')}</section>
${finExtra()}
<p class="cap ctr">Баланс оновлено з урахуванням поступивших платежів. Розрахунок за ${esc(D.mn)} з’явиться після закриття місяця.</p>
<p class="cap ctr"><a class="lnk" href="#" data-a="out">Вийти</a> · <a class="lnk" href="/admin">Адмін</a></p>`;
  }
  const D = S.fin.month, a = S.fin.row, debt = a.r < 0, pre = a.t, sum = debt ? pre - a.r : Math.max(0, pre - a.r);
  return head('Фінанси', sub() + ' · ' + esc(D.title)) +
    `<section class="hero${debt ? '' : ' pos'}"><div class="ch">${I('fin')}<span>Залишок коштів</span></div><div class="big">${nf(a.r)} <u>грн</u></div><div>${debt ? 'потрібно доплатити' : 'на вашому рахунку'}</div></section>
<section class="c info"><div class="ch">${I('cal')}<span>Передоплата на ${esc(D.nx)}</span></div><div class="big s">${nf(pre)} <u>грн</u></div><div class="cap">дорівнює сумі за ${esc(D.mg)}</div><div class="row"><span>${debt ? 'Разом із доплатою' : 'З урахуванням залишку'}</span><b>${nf(sum)} грн</b></div></section>
<section class="c">${[['Баланс на початок ' + D.mg, nf(a.b) + ' грн'], ['Спожито за місяць', nf(a.c) + ' кВт'], ['За електроенергію', nf(a.m) + ' грн'], ['Інші витрати', nf(a.o) + ' грн'], ['Усього до сплати', nf(a.t) + ' грн']].map((r, i, L) => `<div class="row${i === L.length - 1 ? ' tt' : ''}"><span>${esc(r[0])}</span><b>${r[1]}${i === L.length - 1 ? (a.r >= 0 ? ' <em class="paid">оплачено</em>' : ` <em class="paid no">борг ${nf(-a.r)}</em>`) : ''}</b></div>`).join('')}</section>
${finExtra()}
<p class="cap ctr"><a class="lnk" href="#" data-a="out">Вийти</a> · <a class="lnk" href="/admin">Адмін</a></p>`;
}

// ---------- графік відключень ----------
const updLbl = ts => { if (!ts) return ''; const o = { timeZone: 'Europe/Kyiv' }, d = new Date(ts), same = d.toLocaleDateString('uk-UA', o) === new Date().toLocaleDateString('uk-UA', o); return `<div class="cap" style="font-size:11.5px;margin:2px 0 6px">Оновлено ${same ? '' : d.toLocaleDateString('uk-UA', { ...o, day: '2-digit', month: '2-digit' }) + ' '}о ${d.toLocaleTimeString('uk-UA', { ...o, hour: '2-digit', minute: '2-digit' })}</div>`; };
function day(title, segs, now, upd) {
  let tot = 0, out = [], p = 0;
  segs.forEach(([s, e]) => { if (s > p) out.push([p, s, 0]); out.push([s, e, 1]); p = e; tot += e - s; });
  if (p < 24) out.push([p, 24, 0]);
  const pr = Math.round(tot / 24 * 100);
  const bar = segs.map(([s, e]) => `<span style="left:${s / 24 * 100}%;width:${(e - s) / 24 * 100}%"></span>`).join('') + (now == null ? '' : `<em style="left:${now / 24 * 100}%"></em>`);
  return `<div><b>${title}</b>${updLbl(upd)}<div class="tl">${bar}</div><div class="cap tk"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>${out.map(([s, e, k]) => `<div class="row"><span class="rl"><i class="dt" style="background:${k ? 'var(--red)' : 'var(--ok-dot)'}"></i>${t2(s)}–${t2(e)}</span><span class="cap">${du(e - s)}</span></div>`).join('')}<div class="cap" style="margin-top:12px">Разом за добу</div><div class="two sm"><div class="bad"><div class="cap">Без світла</div><b>${du(tot)} · ${pr}%</b></div><div class="good"><div class="cap">Зі світлом</div><b>${du(24 - tot)} · ${100 - pr}%</b></div></div></div>`;
}
const noDay = (t, txt) => `<div><b>${t}</b><div class="note ctr" style="margin-top:10px">${I('clock', 22)}<br><b style="color:var(--tx)">${txt}</b></div></div>`;
function openDlg() {
  const s = S.st; if (!s) return;
  const n = nowH(), td = s.sched.today, tm = s.sched.tomorrow;
  const a = td ? day('Сьогодні, ' + s.sched.todayLabel, td.segs, n, td.upd) : noDay('Сьогодні, ' + s.sched.todayLabel, 'Графіка на сьогодні ще немає');
  const b = tm ? day('Завтра, ' + s.sched.tomorrowLabel, tm.segs, null, tm.upd) : noDay('Завтра, ' + s.sched.tomorrowLabel, 'Графіка на завтра ще немає<br><span class="cap" style="font-weight:400">Зазвичай він з’являється близько 21–22 години вечора</span>');
  const emB = t => `<div class="emb"><b>Екстрені відключення</b><span>${t}</span></div>`, dim = (x, on, t) => on ? emB(t) + x : x;
  let now = '';
  if (td && !emT()) {
    const cur = td.segs.find(q => q[0] <= n && n < q[1]);
    if (cur) now = `<div class="nw"><i class="dt" style="background:var(--red)"></i><span>Зараз за графіком: <b>світла немає, до ${t2(cur[1] % 24)}</b></span></div>`;
    else { const nx = td.segs.find(q => q[0] > n); now = `<div class="nw"><i class="dt" style="background:var(--ok-dot)"></i><span>Зараз за графіком: <b>${nx ? 'світло є, до ' + t2(nx[0]) : 'світло є до кінця доби'}</b></span></div>`; }
  }
  dlg.innerHTML = `<div class="sheet"><div class="grab"></div><div class="top"><div><h2>Графік відключень</h2><span class="chip">Група ${esc(s.sched.group)}</span></div><button class="x" data-a="x" aria-label="Закрити">${I('x')}</button></div>${dim(a, emT(), 'За даними «Ясно» графік зараз не діє, світло можуть вимикати будь-коли.' + (td ? ' Нижче — опублікований графік на сьогодні.' : ''))}${b}${now}</div>`;
  if (!dlg.open) dlg.showModal();
}

// ---------- рендер та події ----------
// блоки, яким потрібен датчик D103: без нього — розмитий вигляд і напис
const nosW = (html, on, big) => on ? `<div class="nos"><div class="nosb" inert aria-hidden="true">${html.replace(/class="c( |")/g,'data-nos="Немає датчика" class="c$1')}</div><div class="nosm"><span><b>Немає датчика</b><small>${big || 'Дані не зчитуються'}</small></span></div></div>` : html;
const MNU = ['Січень','Лютий','Березень','Квітень','Травень','Червень','Липень','Серпень','Вересень','Жовтень','Листопад','Грудень'];
const mkD = mk => { const [y, m] = mk.split('-').map(Number); return '1.' + String(m).padStart(2, '0') + '.' + y; };
const mkN = mk => { const [y, m] = mk.split('-').map(Number); return m === 12 ? (y + 1) + '-01' : y + '-' + String(m + 1).padStart(2, '0'); };
const mlogH = L => { if (!L || !L.length) return ''; const row = x => { const [y, m] = x.mk.split('-').map(Number); return `<div class="rd ml"><div><b>${MNU[m - 1]}${y !== new Date().getFullYear() ? ' ' + y : ''}</b><div class="cap">${mkD(x.mk)}: ${nf(x.gs)} кВт → ${mkD(mkN(x.mk))}: ${nf(x.ge)} кВт</div></div><strong>${nf(x.g)} <u>кВт</u></strong></div>`; };
  return `<div class="mlh">Історія по місяцях · генератор${L[0].demo ? ' <i class="dm">демо</i>' : ''}</div>${row(L[0])}${L.length > 1 ? `<details class="mld"${S.mlOpen ? ' open' : ''} ontoggle="S.mlOpen=this.open"><summary>Попередні місяці <span class="cap">${L.length - 1}</span></summary>${L.slice(1).map(row).join('')}</details>` : ''}`; };
const agoT = ts => { const m = Math.max(1, Math.round((Date.now() - ts) / 60000)); return m < 60 ? m + ' хв' : m < 1440 ? Math.floor(m / 60) + ' год ' + (m % 60 ? m % 60 + ' хв' : '') : Math.floor(m / 1440) + ' дн'; };
const hmT = ts => new Date(ts).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Kyiv' });
const linkBar = () => { const s = S.st; let t = '', d = '';
  if (S.err && S.at) { t = 'Немає з’єднання з сервером'; d = `Перевірте інтернет на телефоні. Показано дані на ${hmT(S.at)}.`; }
  else if (s && s.link && s.link.house) { t = 'Немає зв’язку з датчиками будинку'; d = `Дані не оновлюються ${agoT(s.link.since)} (з ${hmT(s.link.since)}). Ймовірно, у будинку немає інтернету. Спожите за цей час дорахується після відновлення.`; }
  else if (s && s.link && s.link.own) { t = 'Датчик квартири не на зв’язку'; d = `Дані не оновлюються ${agoT(s.link.since)} (з ${hmT(s.link.since)}). Можливо, немає Wi-Fi або живлення датчика. Спожите за цей час дорахується після відновлення.`; }
  return t ? `<div class="lbar" role="status"><b>${t}</b><span>${d}</span></div>` : ''; };
const hTip = i => { const H = window.HC, p = H && H.by[i]; if (!p) return ''; const x = H.X(i) / H.W * 100, hh = h => String(h).padStart(2, '0') + ':00';
  return `<span class="hvl" style="left:${x}%"></span><span class="hdot${p.g ? ' g' : ''}" style="left:${x}%;top:${H.Y(H.cv(p))}%"></span><span class="htip" style="left:${Math.min(80, Math.max(20, x))}%;top:${Math.max(0, H.Y(H.cv(p)))}%"><b>${f2(p.v)} кВт</b>${H.cur === p ? `<span>поки за ${Math.round(H.fr * 60)} хв — година ще триває</span>` : ''}<span>${H.multi ? H.dl(p.d) + ', ' : ''}${hh(p.h)}–${hh(p.h + 1)} · ${p.g ? 'генератор' : 'місто' + (H.ng && H.ng(p.h) ? ', ніч' : '')}</span>${p.pk ? `<span>ривок до ${f2(p.pk)} кВт</span>` : ''}</span>`; };
document.addEventListener('pointerdown', e => { const w = e.target.closest && e.target.closest('.hcw'); if (!w) { if (S.htip != null && !e.target.closest('.hrc')) { S.htip = null; document.querySelectorAll('.hcw .htip,.hcw .hvl,.hcw .hdot').forEach(x => x.remove()); } return; }
  const pick = ev => { const H = window.HC; if (!H) return; const r = w.getBoundingClientRect(), i = Math.max(0, Math.min(H.n * 24 - 1, Math.floor((ev.clientX - r.left) / r.width * H.n * 24))); let j = i; for (let k = 0; k < 4 && !H.by[j]; k++) j = H.by[i - k] ? i - k : H.by[i + k] ? i + k : j; if (!H.by[j]) return;
    S.htip = j; w.querySelectorAll('.htip,.hvl,.hdot,.hpk').forEach(x => x.remove()); w.insertAdjacentHTML('beforeend', hTip(j)); };
  pick(e); const mv = ev => pick(ev), up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up); });
const DWU = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const hrsC = s => { const H = s.hrs; if (!H) return ''; const R = S.hday || 't', nd = H.days.length, sel = R === 'y' ? [H.days[nd - 2]] : R === '3' ? H.days.slice(-3) : R === '7' ? H.days : [H.days[nd - 1]], n = sel.length, multi = n > 1, hasToday = sel[n - 1] === H.days[nd - 1];
  const hh = h => String(h).padStart(2, '0') + ':00', dl = d => { const w = DWU[new Date(d + 'T12:00:00').getDay()]; return w + ' ' + d.slice(8) + '.' + d.slice(5, 7); };
  const all = []; sel.forEach((d, k) => (H.d[d] || []).forEach((z, h) => { if (z) all.push({ i: k * 24 + h, h, d, k, v: z.c + z.g, g: z.g > z.c, gv: z.g, cv0: z.c, pk: z.pk || 0, pg: z.pg || 0 }); }));
  const gpk = all.filter(p => p.gv > 0).reduce((m, p) => !m || p.gv > m.gv ? p : m, null), gjk = all.filter(p => p.gv > 0 && p.pg > 0).reduce((m, p) => !m || p.pg > m.pg ? p : m, null);
  const tot = all.reduce((t, p) => t + p.v, 0), tg = all.reduce((t, p) => t + p.gv, 0), curH = s.now ? Math.floor(s.now.hour) : -1;
  const pts = all;
  const fr = s.now ? s.now.hour % 1 : 1, lastP = pts[pts.length - 1], cv = p => p.v;
  let svg = '<div class="cap" style="padding:30px 0;text-align:center">Даних за цей період ще немає</div>', list = '', ax = '';
  if (pts.length) {
    const W = n * 240, Hh = 100, X = i => (i + .5) * 10, mx0 = Math.max(.4, ...pts.map(cv)) * 1.08, stp = [.1, .2, .25, .5, 1, 2, 5].find(x => mx0 / x <= 5) || 10, mx = Math.ceil(mx0 / stp) * stp, Y = v => Hh - v / mx * Hh;
    // крива розривається там, де немає даних (наприклад, датчик був офлайн)
    const runs = []; for (const p of pts) { const L = runs[runs.length - 1]; if (L && L[L.length - 1].i === p.i - 1) L.push(p); else runs.push([p]); }
    const curve = P => { if (P.length === 1) P = [[P[0][0] - 4, P[0][1]], [P[0][0] + 4, P[0][1]]]; let d = `M${P[0][0]},${P[0][1]}`; for (let k = 0; k < P.length - 1; k++) { const a = P[k - 1] || P[k], b = P[k], c = P[k + 1], e = P[k + 2] || c; d += ` C${b[0] + (c[0] - a[0]) / 6},${Math.min(Hh, b[1] + (c[1] - a[1]) / 6)} ${c[0] - (e[0] - b[0]) / 6},${Math.min(Hh, c[1] - (e[1] - b[1]) / 6)} ${c[0]},${c[1]}`; } return [d, P[0][0], P[P.length - 1][0]]; };
    const paths = runs.map(r => curve(r.map(p => [X(p.i), Y(cv(p))])));
    const stops = pts.map(p => { const col = p.g ? 'var(--gen-dot)' : 'var(--cityq)'; return `<stop offset="${p.i * 10 / W * 100}%" stop-color="${col}"/><stop offset="${(p.i + 1) * 10 / W * 100}%" stop-color="${col}"/>`; }).join('');
    window.HC = { W, n, Y, X, cv, fr, ng: h => { const T = s.ctar || { from: 23, to: 7 }; return T.from > T.to ? (h >= T.from || h < T.to) : (h >= T.from && h < T.to); }, cur: hasToday && lastP && lastP.k === n - 1 && lastP.h === curH ? lastP : null, by: Object.fromEntries(pts.map(p => [p.i, p])), dl, multi };
    const pkP = gpk && pts.includes(gpk) ? gpk : pts.filter(p => cv(p) === p.v).reduce((m, p) => p.v > m.v ? p : m, pts[0]), nowP = hasToday ? pts[pts.length - 1] : null;
    const vl = multi ? Array.from({ length: n * 2 - 1 }, (_, k) => k + 1).filter(k => n < 7 || k % 2 === 0).map(k => `<line x1="${k * 120}" x2="${k * 120}" y1="0" y2="${Hh}" class="${k % 2 ? 'hgv' : 'hgd'}"/>`).join('') : [3, 6, 9, 12, 15, 18, 21].map(h => `<line x1="${h * 10}" x2="${h * 10}" y1="0" y2="${Hh}" class="hgv"/>`).join('');
    const yl = `<div class="hyl">${Array.from({ length: Math.round(mx / stp) + 1 }, (_, k) => `<span style="top:${Y(k * stp)}%">${String(+(k * stp).toFixed(2)).replace('.', ',')}</span>`).join('')}</div>`;
    svg = `<div class="hcx">${yl}<div class="hcw" data-noswipe><svg class="hcv" viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="hcg" x1="0" x2="${W}" gradientUnits="userSpaceOnUse">${stops}</linearGradient></defs>
${(() => { const T = s.ctar || { from: 23, to: 7 }, rs = T.from > T.to ? [[T.from, 24], [0, T.to]] : [[T.from, T.to]]; return Array.from({ length: n }, (_, k) => rs.map(([a0, b0]) => `<rect x="${k * 240 + a0 * 10}" y="0" width="${(b0 - a0) * 10}" height="${Hh}" class="hnt"/>`).join('')).join(''); })()}${Array.from({ length: Math.round(mx / stp) + 1 }, (_, k) => `<line x1="0" x2="${W}" y1="${Y(k * stp)}" y2="${Y(k * stp)}" class="hgl"/>`).join('')}${vl}
${paths.map(([d, x0, x1]) => `<path d="${d} L${x1},${Hh} L${x0},${Hh} Z" fill="url(#hcg)" opacity=".22"/><path d="${d}" fill="none" stroke="url(#hcg)" stroke-width="${multi ? 1.8 : 2.4}" vector-effect="non-scaling-stroke" stroke-linecap="round"/>`).join('')}</svg>
${S.htip != null && HC.by[S.htip] ? hTip(S.htip) : `<span class="hpk" style="left:${X(pkP.i) / W * 100}%;top:${Y(pkP.v)}%">${f2(pkP === gpk ? pkP.gv : pkP.v)}</span>`}${nowP ? `<span class="hnow" style="left:${X(nowP.i) / W * 100}%;top:${Y(cv(nowP))}%"></span>` : ''}</div></div>`;
    ax = multi ? `<div class="hax hax2 haxd">${sel.map(d => `<span>${n > 3 ? DWU[new Date(d + 'T12:00:00').getDay()] : dl(d)}</span>`).join('')}</div>` : '<div class="hax hax2"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>';
    const evSegs = () => { // відрізки за фактичним часом перемикань (кВт: генератор — з генераторної частини годин, місто — з міської)
      const di2 = H.days.indexOf(sel[0]), d0 = H.ms && H.ms[di2]; if (!H.ev || !H.ev.length || d0 == null) return null; const d1 = Math.min(d0 + 864e5, (s.now && s.now.ts) || Date.now()), arr2 = H.d[sel[0]] || [];
      const iv = []; H.ev.forEach((e, i) => { const a = Math.max(e.ts, d0), b = Math.min(i + 1 < H.ev.length ? H.ev[i + 1].ts : d1, d1); if (b <= a) return; const L = iv[iv.length - 1]; if (L && L.m === e.m && Math.abs(L.e - a) < 1000) L.e = b; else iv.push({ m: e.m, s: a, e: b, v: 0 }); });
      if (!iv.length || iv[0].s > d0 + 6e4) return null;
      for (let h = 0; h < 24; h++) { const z = arr2[h]; if (!z) continue; const hs = d0 + h * 36e5, he = hs + 36e5;
        for (const [m, val] of [['gen', z.g], ['city', z.c]]) { if (!val) continue; let best = null, bo = 0; for (const x of iv) { if (x.m !== m) continue; const o = Math.min(he, x.e) - Math.max(hs, x.s); if (o > bo) { bo = o; best = x; } } if (best) best.v += val; } }
      const t = ms => { const x = new Date(ms).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Kyiv' }); return ms >= d0 + 864e5 - 1000 ? '24:00' : x; };
      return iv.map(x => `<div class="hsr"><i class="dt" style="background:var(${x.m === 'gen' ? '--gen-dot' : '--cityq'})"></i><span>${t(x.s)}–${x.e >= d1 - 1000 && d1 < d0 + 864e5 ? 'зараз' : t(x.e)}</span><span class="cap">${x.m === 'gen' ? 'генератор' : 'місто'} · ${dur((x.e - x.s) / 6e4)}</span><b>${f2(x.v)} кВт</b></div>`).join(''); };
    const evL = !multi ? evSegs() : null;
    if (evL) list = evL;
    else if (!multi) { const S2 = []; for (const p of all) { const L = S2[S2.length - 1]; if (L && L.g === p.g && L.e === p.h) { L.e = p.h + 1; L.v += p.v; } else S2.push({ g: p.g, s: p.h, e: p.h + 1, v: p.v }); }
      list = S2.map(x => `<div class="hsr"><i class="dt" style="background:var(${x.g ? '--gen-dot' : '--cityq'})"></i><span>${hh(x.s)}–${hh(x.e)}</span><span class="cap">${x.g ? 'генератор' : 'місто'} · ${x.e - x.s} год</span><b>${f2(x.v)} кВт</b></div>`).join(''); }
    else list = sel.slice().reverse().map(d => { const a = all.filter(p => p.d === d); if (!a.length) return ''; const gh = a.filter(p => p.g).length, v = a.reduce((t, p) => t + p.v, 0), g = a.reduce((t, p) => t + p.gv, 0);
      return `<div class="hsr hsd"><span>${dl(d)}</span><span class="cap hs2">${gh ? `<span><i class="dt" style="background:var(--gen-dot)"></i>генератор ${gh} год · ${f2(g)} кВт</span>` : ''}${a.length - gh ? `<span><i class="dt" style="background:var(--cityq)"></i>місто ${a.length - gh} год · ${f2(v - g)} кВт</span>` : ''}</span><b>${f2(v)} кВт</b></div>`; }).join('');
  }
  return `<section class="c hrc"><div class="ch">${I('chart')}<span>Споживання по годинах</span>${H.demo ? '<i class="dm">демо</i>' : ''}</div>
<div class="sg hsg">${[['t', 'Сьогодні'], ['y', 'Вчора'], ['3', '3 дні'], ['7', 'Тиждень']].map(([k, l]) => `<button class="${R === k ? 'on' : ''}" data-a="hday" data-v="${k}">${l}</button>`).join('')}</div>
<div class="htt"><div><span class="cap">Разом</span><b>${f2(tot)} <u>кВт</u></b></div><div><span class="cap">На генераторі</span><b class="hg">${f2(tg)} <u>кВт</u></b></div></div>${gpk ? `<div class="hpkr"><div><span class="cap">Пік за годину</span><b>${f2(gpk.gv)} кВт</b><span class="hpc">${multi ? DWU[new Date(gpk.d + 'T12:00:00').getDay()] + ' ' : ''}${hh(gpk.h)}–${hh(gpk.h + 1)}</span></div>${gjk ? `<div><span class="cap">Ривок (миттєво)</span><b>${f2(gjk.pg)} кВт</b><span class="hpc">${multi ? DWU[new Date(gjk.d + 'T12:00:00').getDay()] + ' ' : ''}${hh(gjk.h)}–${hh(gjk.h + 1)}</span></div>` : ''}</div>` : ''}
${svg}${ax}${list ? `<div class="hss">${list}</div>` : ''}</section>`; };
const fuelBar = () => { const f = S.st && S.st.fuel; if (!f || !f.duty) return ''; const dn = f.demo && S.demoFuelDone, run = dn ? 0 : f.run, left = dn ? f.tank * 60 : f.left, need = dn ? false : f.need, dd = m => dur(Math.max(0, m));
  if (!need) return `<div class="fchip">⛽ Генератор заправлено · до заправки ≈ ${dd(left)}${!f.demo && f.by && f.by !== 'admin' ? ' · кв. ' + esc(f.by) : ''}</div>`;
  return `<div class="fbar"><div class="fb1"><span class="fbi">⛽</span><div><b>${f.crit ? 'Бак на межі — заправте генератор!' : 'Заправте генератор'}</b><div class="fbs">${f.has ? 'Відпрацював ' + dd(run) + ' після заправки · бака вистачить ≈ ' + dd(left) : 'Заправку ще не відмічено'}</div></div></div><button class="fbb" data-a="refuel">✅ Заправлено</button></div>`; };
async function refuelDo() { const f = S.st && S.st.fuel; if (!f || !confirm('Відмітити, що генератор заправлено?')) return;
  if (f.demo) { S.demoFuelDone = true; render(); return; }
  try { const r = await fetch('/api/refuel', { method: 'POST' }); if (!r.ok) throw 0; await load(); } catch (_) { alert('Не вдалося відмітити. Спробуйте ще раз.'); } }
function render() {
  document.body.dataset.mode = S.st && S.st.mode === 'gen' ? (S.st.nogen ? 'off' : 'gen') : 'city';
  if (!S.auth) { $('app').innerHTML = loginScr(); $('nav').innerHTML = ''; return; }
  if (S.st && S.st.nogen && S.view !== 'home' && S.view !== 'stats') S.view = 'home';
  $('app').innerHTML = linkBar() + (S.st && S.st.nogen ? '' : fuelBar()) + ({ home: S.st && S.st.nogen ? homeNg : home, all, sys, stats: S.st && S.st.nogen ? statsNg : stats, fin })[S.view]();
  $('nav').innerHTML = '<div>' + Object.keys(TN).filter(k => !(S.st && S.st.nogen) || k === 'home' || k === 'stats').map(k => `<button class="tab${k === S.view ? ' on' : ''}" data-a="tab" data-v="${k}"${k === S.view ? ' aria-current="page"' : ''}>${I(k, 22)}${k === 'home' && S.st && S.st.nogen ? 'Головна' : TN[k]}</button>`).join('') + '</div>';
  tick(); if (dlg.open) openDlg();
}
function softRender() { const t = document.activeElement && document.activeElement.tagName; if (t === 'INPUT' || t === 'SELECT') return; render(); }
let lastLoad = 0;
async function load() {
  lastLoad = Date.now();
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
// ---------- сповіщення (Web Push) ----------
const PS = { sub: null, msg: '', busy: false, prefs: null, kinds: null, quiet: { on: false, from: 23, to: 8 } };
const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const pushOk = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const b64u2u8 = s => { const p = '='.repeat((4 - s.length % 4) % 4), r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, c => c.charCodeAt(0)); };
async function pushInit() {
  if (!('serviceWorker' in navigator)) return;
  try { const reg = await navigator.serviceWorker.register('/sw.js'); if (pushOk()) PS.sub = await reg.pushManager.getSubscription(); } catch (_) {}
  // самолікування: підписка є в браузері, а на сервері її могло не бути (стерта після помилки пуш-сервісу або інша квартира)
  if (PS.sub && S.apt) { try { await fetch('/api/push/sub', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sub: PS.sub.toJSON(), apt: S.apt }) }); } catch (_) {} }
  if (PS.sub) await pushPrefs(); else render();
}
function pushCard() {
  let body;
  if (!pushOk()) body = isIos && !standalone() ? '<p class="cap">Щоб отримувати сповіщення на iPhone, додайте сайт на екран «Додому»: кнопка «Поділитися» → «На екран “Додому”», потім відкрийте «Світло» з іконки й увімкніть сповіщення тут.</p>' : '<p class="cap">Цей браузер не підтримує сповіщення.</p>';
  else if (PS.sub) body = '<p class="cap">Сповіщення увімкнено на цьому пристрої. Що надсилати:</p>' + (PS.prefs ? presetBtns() + Object.keys(PS.kinds).filter(k => !(S.st && S.st.nogen && ['fuel', 'bal', 'calc', 'volt'].includes(k))).map(k => `<label class="prf"><input type="checkbox" data-pk="${k}"${PS.prefs[k] ? ' checked' : ''}><span>${esc(PS.kinds[k])}</span></label>`).join('') + quietBox() : '') + '<div class="btns"><button class="btn" data-a="ptest">Надіслати тестове</button> <button class="btn alt" data-a="ptest10">Тест через 10 с</button> <button class="btn alt" data-a="ptestall">Усі сповіщення (через 10 с)</button> <button class="btn alt" data-a="poff">Вимкнути</button></div>';
  else body = S.st && S.st.nogen ? '<p class="cap" style="font-size:13.5px;line-height:1.4">Повідомимо, коли світло зникне або з’явиться, і коли вийде новий графік.</p><div class="btns"><button class="btn" data-a="pon" style="width:100%">🔔 Увімкнути сповіщення</button></div>' : '<p class="cap">Отримуйте повідомлення, коли зникає чи з’являється світло.</p><div class="btns"><button class="btn" data-a="pon">Увімкнути сповіщення</button></div>';
  return `<section class="c"><div class="ch">${I('bolt')}<span>Сповіщення</span></div>${body}${PS.msg ? '<p class="cap" style="margin-top:8px">' + esc(PS.msg) + '</p>' : ''}</section>`;
}
async function pushOn() {
  PS.msg = ''; try {
    const perm = await Notification.requestPermission(); if (perm !== 'granted') { PS.msg = 'Дозвіл на сповіщення не надано. Його можна змінити в налаштуваннях браузера.'; return render(); }
    const reg = await navigator.serviceWorker.ready, key = (await (await fetch('/api/push/key')).json()).key;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u2u8(key) });
    const r = await fetch('/api/push/sub', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sub: sub.toJSON(), apt: S.apt }) });
    if (!r.ok) throw new Error('save'); PS.sub = sub; pushPrefs(); PS.msg = 'Готово. Натисніть «Надіслати тестове».';
  } catch (e) { PS.msg = 'Не вдалося увімкнути сповіщення: ' + (e && e.message || e); }
  render();
}
const hOpts = sel => Array.from({ length: 24 }, (_, h) => `<option value="${h}"${h === +sel ? ' selected' : ''}>${String(h).padStart(2, '0')}:00</option>`).join('');
function presetBtns() { const ks = Object.keys(PS.kinds), all = ks.every(k => PS.prefs[k]), lt = ks.every(k => PS.prefs[k] === (k === 'mode'));
  return `<div class="btns" style="margin:6px 0 4px"><button class="btn${all ? '' : ' alt'}" data-a="ppall">Усі</button><button class="btn${lt ? '' : ' alt'}" data-a="pplight">Лише світло зникло / з’явилося</button></div>`; }
function quietBox() { const q = PS.quiet || {}; return `<div class="prf" style="flex-wrap:wrap"><label style="display:flex;align-items:center;gap:10px;flex:1 1 100%"><input type="checkbox" data-pq="on"${q.on ? ' checked' : ''}><span>Не турбувати вночі (без сповіщень)</span></label><span class="cap" style="flex:1 1 100%">Поки вимкнено, події все одно зберігаються в «Останніх подіях».</span><span class="cap">з</span><select data-pq="from">${hOpts(q.from)}</select><span class="cap">до</span><select data-pq="to">${hOpts(q.to)}</select></div>`; }
async function pushPrefs(set, quiet) { if (!PS.sub) return; try { const r = await (await fetch('/api/push/prefs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: PS.sub.endpoint, prefs: set, quiet, apt: S.apt }) })).json(); if (r.prefs) { PS.prefs = r.prefs; PS.kinds = r.kinds; } if (r.quiet) PS.quiet = r.quiet; } catch (_) {} render(); }
async function pushOff() { try { if (PS.sub) { await fetch('/api/push/unsub', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: PS.sub.endpoint, apt: S.apt }) }); await PS.sub.unsubscribe(); } } catch (_) {} PS.sub = null; PS.msg = 'Сповіщення вимкнено.'; render(); }
async function pushTest(delay, all) { PS.msg = all ? 'Згорніть застосунок: через ' + delay + ' с прийде серія з усіх типів сповіщень (по одному кожні 2–3 с).' : delay ? 'Згорніть застосунок: сповіщення прийде через ' + delay + ' с.' : 'Надсилаю…'; render(); try { const r = await (await fetch('/api/push/test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: PS.sub.endpoint, delay: delay || 0, all: !!all, apt: S.apt }) })).json(); if (r.delayed) return; PS.msg = r.ok ? 'Надіслано. Сповіщення має з’явитися за кілька секунд.' : 'Не вдалося надіслати: ' + (r.r && r.r[0] || r.error || ''); } catch (e) { PS.msg = 'Помилка мережі.'; } render(); }

document.addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a, v = b.dataset.v;
  if (a === 'ppall' || a === 'pplight') { for (const k of Object.keys(PS.kinds || {})) PS.prefs[k] = a === 'ppall' || k === 'mode'; pushPrefs(PS.prefs); } else if (a === 'fmore') { S.feedN = (S.feedN || 10) + 10; render(); } else if (a === 'pon') pushOn(); else if (a === 'poff') pushOff(); else if (a === 'ptest') pushTest(); else if (a === 'ptest10') pushTest(10); else if (a === 'ptestall') pushTest(10, true);
  else if (a === 'per') { S.per = v; if (S.view === 'stats') render(); }
  else if (a === 'cp') { S.cp = v; render(); }
  else if (a === 'refuel') refuelDo();
  else if (a === 'hday') { S.hday = v; S.htip = null; render(); }
  else if (a === 'src') { S.srcSel = v; S.srcMode = S.lastNm || 'city'; render(); }
  else if (a === 'dlg') openDlg();
  else if (a === 'x') dlg.close();
  else if (a === 'tab') location.hash = v;
  else if (a === 'pin') pinGo();
  else if (a === 'lgo') loginGo();
  else if (a === 'chg') { e.preventDefault(); S.apt = null; S.finS = 'idle'; try { localStorage.removeItem('apt'); } catch (_) {} render(); }
  else if (a === 'gout') { e.preventDefault(); S.apt = null; S.auth = false; S.st = null; try { localStorage.removeItem('apt'); } catch (_) {} load(); }
  else if (a === 'guest') { e.preventDefault(); S.apt = 'info'; try { localStorage.setItem('apt', 'info'); } catch (_) {} load(); }
  else if (a === 'out') { e.preventDefault(); fetch('/api/logout', { method: 'POST' }).then(() => { S.finS = 'idle'; S.apt = null; S.fin = null; try { localStorage.removeItem('apt'); } catch (_) {} load(); }); }
});
document.addEventListener('change', e => { if (e.target.id === 'apt' && e.target.value) { S.apt = e.target.value; S.finS = 'idle'; try { localStorage.setItem('apt', S.apt); } catch (_) {} load(); } });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'pin') pinGo();
  if (e.key === 'Enter' && e.target.id === 'lpin') loginGo(); });
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
// потягнути шторку вниз (за смужку, шапку або коли прокручено до верху) — закрити
(() => {
  let y0 = null, dy = 0, t0 = 0, fromTop = false;
  dlg.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) return; const onHead = !!e.target.closest('.grab,.top');
    if (!onHead && dlg.scrollTop > 0) { y0 = null; return; }
    y0 = e.touches[0].clientY; dy = 0; t0 = Date.now(); fromTop = onHead; dlg.style.transition = 'none';
  }, { passive: true });
  dlg.addEventListener('touchmove', e => {
    if (y0 == null) return; dy = e.touches[0].clientY - y0;
    if (dy <= 0) { if (!fromTop) y0 = null; dlg.style.transform = ''; return; }
    if (!fromTop && dlg.scrollTop > 0) { y0 = null; return; }
    dlg.style.transform = `translateY(${dy}px)`; if (e.cancelable) e.preventDefault();
  }, { passive: false });
  const end = () => {
    if (y0 == null) return; const fast = dy > 40 && Date.now() - t0 < 250; y0 = null;
    dlg.style.transition = 'transform .22s ease';
    if (dy > 110 || fast) { dlg.style.transform = 'translateY(100%)'; setTimeout(() => { dlg.close(); dlg.style.transform = ''; dlg.style.transition = ''; }, 200); }
    else dlg.style.transform = '';
  };
  dlg.addEventListener('touchend', end); dlg.addEventListener('touchcancel', end);
  dlg.addEventListener('click', e => { if (e.target.closest('.grab')) dlg.close(); });
})();
function route() { const h = location.hash.slice(1); S.view = TN[h] ? h : 'home'; if (S.view === 'fin') S.finS = 'idle'; S.srcSel = null; S.per = 'day'; render(); window.scrollTo(0, 0); }
window.addEventListener('hashchange', route);
// свайп вліво/вправо перемикає внутрішні таби сторінки (.seg)
(() => {
  let t0 = null;
  const skip = el => el && el.closest && el.closest('input,select,textarea,[data-noswipe],#dlg,dialog');
  document.addEventListener('touchstart', e => {
    if (e.touches.length !== 1 || (dlg && dlg.open) || skip(e.target)) { t0 = null; return; }
    const t = e.touches[0]; t0 = { x: t.clientX, y: t.clientY, t: Date.now(), el: e.target };
  }, { passive: true });
  document.addEventListener('touchend', e => {
    if (!t0) return; const t = e.changedTouches[0], dx = t.clientX - t0.x, dy = t.clientY - t0.y, dt = Date.now() - t0.t, own = t0.el.closest && t0.el.closest('.hrc'); t0 = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.8 || dt > 700) return;
    const bs = own ? own.querySelector('.hsg') : [...document.querySelectorAll('#app .seg')].find(g => g.querySelectorAll('button').length > 1); if (!bs) return; // свайп у блоці «Споживання по годинах» — його власні таби
    const b = [...bs.querySelectorAll('button')], i = b.findIndex(x => x.classList.contains('on')), j = i + (dx < 0 ? -1 : 1);
    if (i < 0 || j < 0 || j >= b.length) return;
    b[j].click();
  }, { passive: true });
})();
route(); load(); pushInit();
setInterval(() => { if (Date.now() - lastLoad >= (document.hidden ? 300000 : 4500)) load(); }, 1000); // дані з датчиків приходять раз на 5 с; згорнуто — раз на 5 хв

document.addEventListener('change', e => { const k = e.target.dataset && e.target.dataset.pk; if (!k || !PS.prefs) return; PS.prefs[k] = e.target.checked; pushPrefs(PS.prefs); });

// червоний бейдж на іконці: скидається, коли застосунок відкрито
const clearBadge = () => { try { if (navigator.clearAppBadge) navigator.clearAppBadge(); } catch (_) {} try { if (window.caches) caches.open('badge').then(ch => ch.put('/__badge', new Response('0'))).catch(() => {}); } catch (_) {} };
clearBadge(); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { clearBadge(); if (Date.now() - lastLoad > 3000) load(); } }); window.addEventListener('focus', clearBadge);
document.addEventListener('change', e => { const k = e.target.dataset && e.target.dataset.pq; if (!k || !PS.quiet) return; PS.quiet[k] = k === 'on' ? e.target.checked : +e.target.value; pushPrefs(undefined, PS.quiet); });

// без масштабування пальцями (iOS ігнорує user-scalable=no)
['gesturestart', 'gesturechange'].forEach(ev => document.addEventListener(ev, e => e.preventDefault(), { passive: false }));
document.addEventListener('touchmove', e => { if (e.touches.length > 1 || (e.scale && e.scale !== 1)) e.preventDefault(); }, { passive: false });
