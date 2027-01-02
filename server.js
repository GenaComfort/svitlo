'use strict';
// Світло: сервер без зовнішніх залежностей (тільки Node.js).
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), os = require('os');
const { execFile } = require('child_process');
const E = process.env;
const PORT = +E.PORT || 3000, DATA = E.DATA_DIR || path.join(__dirname, 'data'), TZ = E.TZ_NAME || 'Europe/Kyiv';
const SECRET = E.SECRET || crypto.randomBytes(32).toString('hex');
const ADMIN_PW = E.ADMIN_PASSWORD || '', INGEST_KEY = E.INGEST_KEY || '';
const INPUT_A = +E.INPUT_A || 63, GEN_KW = +E.GEN_KW || 260, MIN_V = +E.CITY_MIN_V || 150, STALE = (+E.STALE_MIN || 3) * 60000, DEMO = E.DEMO === '1';
const PUB = fs.existsSync(path.join(__dirname, 'public', 'index.html')) ? path.join(__dirname, 'public') : __dirname; // запасной вариант: файлы лежат в корне
const PUB_OK = new Set(['index.html','admin.html','app.js','admin.js','style.css','skin.css','manifest.webmanifest','sw.js','icon-192.png','icon-512.png','apple-touch-icon.png']);
const RU = ['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];
const UKN = ['Січень','Лютий','Березень','Квітень','Травень','Червень','Липень','Серпень','Вересень','Жовтень','Листопад','Грудень'];
const CITY_T = +E.CITY_TARIFF || 4.32;
const UKG = ['січня','лютого','березня','квітня','травня','червня','липня','серпня','вересня','жовтня','листопада','грудня'];

// ---------- сховище (JSON-файл, атомарний запис) ----------
fs.mkdirSync(DATA, { recursive: true });
const DBF = path.join(DATA, 'db.json');
let db = { apts: {}, dev: {}, periods: [], events: [], months: {}, pins: {}, sched: { group: E.OUTAGE_GROUP || '15.1', days: {} }, mode: 'unknown', modeSince: Date.now(), lastIngest: 0 };
try { Object.assign(db, JSON.parse(fs.readFileSync(DBF, 'utf8'))); } catch (e) {}
db.hist = db.hist || []; db.histH = db.histH || []; db.histG = db.histG || [];
if (!db.histG.length) for (const h of db.hist) { if (h.m !== 'gen') continue; const hb = Math.floor(h.t / 36e5) * 36e5, L = db.histG[db.histG.length - 1]; if (L && L.t === hb) { L.p = +((L.p * L.n + h.p) / (L.n + 1)).toFixed(2); L.n++; } else db.histG.push({ t: hb, p: h.p, n: 1 }); } // лише години роботи генератора db.vlog = db.vlog || []; db.logins = db.logins || [];
let dirty = false;
const touch = () => { dirty = true; };
function save() { if (!dirty) return; dirty = false; const t = DBF + '.tmp'; fs.writeFileSync(t, JSON.stringify(db)); fs.renameSync(t, DBF); }

// ---------- час у часовому поясі ----------
const FMT = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const lp = ts => { const o = {}; for (const p of FMT.formatToParts(ts)) o[p.type] = p.value; return o; };
const dstr = ts => { const o = lp(ts); return o.year + '-' + o.month + '-' + o.day; };
const hnow = ts => { const o = lp(ts); return +o.hour + (+o.minute) / 60 + (+o.second) / 3600; };
// двозонний тариф міста: ніч [from, to) за місцевим часом, коефіцієнт k
const ctar = () => (db.ctar = db.ctar || { day: CITY_T, k: 0.5, from: 23, to: 7 });
const isNight = ts => { const T = ctar(), h = Math.floor(hnow(ts)); return T.from > T.to ? (h >= T.from || h < T.to) : (h >= T.from && h < T.to); };
const mid = ts => ts - hnow(ts) * 3600e3;

// ---------- режим: місто / генератор ----------
const CITY_STALE = (+E.CITY_STALE_SEC || 60) * 1000; // скільки секунд мовчання D101 (ввід міста) = світла немає
function evalMode(now) {
  const f = d => d && now - d.ts < STALE, fc = d => d && now - d.ts < CITY_STALE, c = db.dev.city, g = db.dev.generator;
  const cityOk = fc(c) && c.v.length > 0 && Math.min(...c.v) >= MIN_V;
  const genOn = f(g) && ((g.v.length && Math.max(...g.v) >= MIN_V) || g.p > 0.3);
  // немає окремого датчика генератора: міста нема (датчик мовчить), а квартири передають дані -> працює генератор
  const aptOn = c && !fc(c) && Object.values(db.apts).some(A => A.last && now - A.last.ts < STALE);
  // датчиків у квартирах ще немає зовсім: мовчання D101 (ввід міста) вважаємо відключенням міста → генератор
  const noApt = c && !fc(c) && !Object.values(db.apts).some(A => A.last);
  return cityOk ? 'city' : genOn || aptOn || noApt ? 'gen' : (f(c) || f(g)) ? 'off' : 'unknown';
}
// режим (місто/генератор) у момент t за журналом подій; невідомий → останній відомий
function modeAt(t) { let m = null; for (const e of db.events) { if (e.ts > t) break; if (e.mode === 'city' || e.mode === 'gen') m = e.mode; } return m || (db.lastReal && db.lastReal.m) || 'city'; }
function hhAdd(A, t, k, v) { const hb = Math.floor(t / 36e5) * 36e5, H = A.hh = A.hh || []; let i = H.length - 1; while (i >= 0 && H[i][0] > hb) i--;
  if (i >= 0 && H[i][0] === hb) H[i][k === 'g' ? 2 : 1] = +(H[i][k === 'g' ? 2 : 1] + v).toFixed(4); else H.splice(i + 1, 0, k === 'g' ? [hb, 0, +v.toFixed(4), 0] : [hb, +v.toFixed(4), 0, 0]); }
function nightSplit(A, now) { // частка ночі в кВт міста за періоди — за погодинними даними
  const o = lp(now), td = dstr(now), yd = dstr(now - 864e5), mk = td.slice(0, 7), pmk = dstr(now - +o.day * 864e5).slice(0, 7), wk = new Set(Array.from({ length: 7 }, (_, i) => dstr(now - i * 864e5)));
  const R = { d: [0, 0], y: [0, 0], w: [0, 0], m: [0, 0], pm: [0, 0] };
  for (const H of (A && A.hh) || []) { const c = H[1]; if (!(c > 0)) continue; const dk = dstr(H[0]), mm = dk.slice(0, 7), nn = isNight(H[0]), add = k => { R[k][1] += c; if (nn) R[k][0] += c; };
    if (dk === td) add('d'); if (dk === yd) add('y'); if (wk.has(dk)) add('w'); if (mm === mk) add('m'); if (mm === pmk) add('pm'); }
  return k => (R[k][1] ? R[k][0] / R[k][1] : 0); }
function bookSpread(A, delta, t0, t1, sign = 1) { // рівномірно по часу [t0,t1], з поділом на години, доби й режими
  const cuts = new Set([t0, t1]); for (let h = Math.ceil(t0 / 36e5) * 36e5; h < t1; h += 36e5) cuts.add(h); for (const e of db.events) if (e.ts > t0 && e.ts < t1) cuts.add(e.ts);
  const xs = [...cuts].sort((a, b) => a - b);
  for (let i = 0; i < xs.length - 1; i++) { const x = xs[i], y = xs[i + 1], v = sign * delta * (y - x) / (t1 - t0); if (!v) continue; const k = modeAt(x) === 'gen' ? 'g' : 'c', dk = dstr(x), mk = dk.slice(0, 7);
    A[k] += v; (A.d[dk] = A.d[dk] || { c: 0, g: 0 })[k] += v; (A.m[mk] = A.m[mk] || { c: 0, g: 0 })[k] += v; hhAdd(A, x, k, v); if (k === 'c' && isNight(x)) A.cn = Math.max(0, (A.cn || 0) + v); if (A.sess && x < A.sess.since) A.sess.base += v; }
  touch(); }
function gapMove(items, toFrom) { // toFrom=true: кВт·год провалу в режим «до провалу»; false: у протилежний (переключення джерела)
  for (const [ik, amt] of Object.entries(items)) { const [a, dk, mk, k] = ik.split('|'), A = db.apts[a]; if (!A) continue; const k2 = k === 'g' ? 'c' : 'g', [x, y] = toFrom ? [k, k2] : [k2, k];
    A[x] -= amt; A[y] += amt; if (A.d[dk]) { A.d[dk][x] -= amt; A.d[dk][y] += amt; } if (A.m[mk]) { A.m[mk][x] -= amt; A.m[mk][y] += amt; } }
}
const GAP_INV_MIN = 15; // скільки хвилин провалу зв'язку вважаємо переключенням джерела
// відключення за графіком, яке діє «зараз»: те, що охоплює момент now; якщо фактично вимкнули трохи раніше/пізніше — найближче в межах години
function curOutage(now) {
  const h0 = hnow(now), segs = []; for (const [off, t] of [[-24, now - 864e5], [0, now], [24, now + 864e5]]) for (const z of (db.sched.days[dstr(t)] || [])) segs.push([z[0] + off, z[1] + off]);
  segs.sort((a, b) => a[0] - b[0]); const m = []; for (const z of segs) { const l = m[m.length - 1]; if (l && z[0] <= l[1] + 1e-6) l[1] = Math.max(l[1], z[1]); else m.push([z[0], z[1]]); }
  const inn = m.find(z => z[0] <= h0 && h0 < z[1]) || m.filter(z => z[0] > h0 && z[0] - h0 <= 1).sort((a, b) => a[0] - b[0])[0] || m.filter(z => z[1] <= h0 && h0 - z[1] <= 1).sort((a, b) => b[1] - a[1])[0];
  if (!inn) return null; const f = x => { const t = Math.round(((x % 24) + 24) % 24 * 60) % 1440; return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); }; return f(inn[0]) + '–' + f(inn[1]);
}
// пояснення до пуша: як відключення/увімкнення співвідноситься з графіком
// відключення за графіком в абсолютному часі (вчора…завтра), суміжні злиті
function schedAbs(now) { const out = []; for (const k of [-1, 0, 1]) { const t = now + k * 864e5, m0 = mid(t); for (const z of (db.sched.days[dstr(t)] || [])) out.push([m0 + z[0] * 36e5, m0 + z[1] * 36e5]); }
  out.sort((a, b) => a[0] - b[0]); const m = []; for (const z of out) { const l = m[m.length - 1]; if (l && z[0] <= l[1] + 1000) l[1] = Math.max(l[1], z[1]); else m.push(z); } return m; }
function onNote(now, from) { // пояснення до «Світло з'явилося»: порівнюємо з відключенням за графіком, яке йшло, коли світло зникло
  if (emergOn(dstr(now), Date.now())) return 'Ще діють екстрені відключення: світло можуть вимкнути знову';
  if (!db.sched.days[dstr(now)] && !db.sched.days[dstr(from)]) return '';
  const m = schedAbs(now), hm = t => { const o = lp(t); return o.hour + ':' + o.minute; }, end = z => (lp(z[1]).hour === '00' && lp(z[1]).minute === '00' && z[1] > z[0] ? '24:00' : hm(z[1]));
  const mn = ms => { const t = Math.round(Math.abs(ms) / 6e4); return t >= 60 ? Math.floor(t / 60) + ' год' + (t % 60 ? ' ' + t % 60 + ' хв' : '') : t + ' хв'; };
  const z = (from ? m.find(q => q[0] - 36e5 <= from && from < q[1]) : null) || m.find(q => q[0] <= now && now < q[1]);
  if (!z) return 'Відключення було позапланове';
  const d = now - z[1];
  if (Math.abs(d) <= 15 * 6e4) return 'Як за графіком: відключення ' + hm(z[0]) + '–' + end(z);
  if (d < 0) return 'Раніше графіка на ' + mn(d) + ': за графіком відключення до ' + end(z);
  return 'За графіком увімкнення о ' + end(z) + ', дали на ' + mn(d) + ' пізніше';
}
function offNote(now) { // пояснення до «Світло зникло»: порівнюємо з відключенням за графіком
  if (emergOn(dstr(now), Date.now())) return 'Екстрені відключення: графік зараз не діє';
  if (!db.sched.days[dstr(now)]) return '';
  const m = schedAbs(now), hm = t => { const o = lp(t); return o.hour + ':' + o.minute; }, end = z => (lp(z[1]).hour === '00' && lp(z[1]).minute === '00' && z[1] > z[0] ? '24:00' : hm(z[1]));
  const mn = ms => { const t = Math.round(Math.abs(ms) / 6e4); return t >= 60 ? Math.floor(t / 60) + ' год' + (t % 60 ? ' ' + t % 60 + ' хв' : '') : t + ' хв'; };
  const z = m.find(q => q[0] - 36e5 <= now && now < q[1]);
  if (!z) return 'Відключення позапланове';
  const d = now - z[0], g = 'за графіком відключення ' + hm(z[0]) + '–' + end(z);
  if (Math.abs(d) <= 15 * 6e4) return 'Як за графіком: відключення ' + hm(z[0]) + '–' + end(z);
  return (d < 0 ? 'Раніше' : 'Пізніше') + ' графіка на ' + mn(d) + ': ' + g;
}
function schedNote(kind, now) {
  if (!db.sched.days[dstr(now)]) return '';
  const h0 = hnow(now), segs = []; for (const [off, t] of [[-24, now - 864e5], [0, now], [24, now + 864e5]]) for (const z of (db.sched.days[dstr(t)] || [])) segs.push([z[0] + off, z[1] + off]);
  segs.sort((a, b) => a[0] - b[0]); const m = []; for (const z of segs) { const l = m[m.length - 1]; if (l && z[0] <= l[1] + 1e-6) l[1] = Math.max(l[1], z[1]); else m.push([z[0], z[1]]); }
  const f = x => { const t = Math.round(((x % 24) + 24) % 24 * 60) % 1440; return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); }, fe = x => (x > 0 && Math.abs(x % 24) < 1e-6 ? '24:00' : f(x)), mn = x => { const t = Math.round(x * 60); return t >= 60 ? Math.floor(t / 60) + ' год' + (t % 60 ? ' ' + t % 60 + ' хв' : '') : t + ' хв'; };
  const inn = m.find(z => z[0] <= h0 && h0 < z[1]);
  if (kind === 'off') {
    if (inn) return 'За графіком: відключення ' + f(inn[0]) + '–' + fe(inn[1]) + (h0 - inn[0] > .25 ? ' (світло протрималось на ' + mn(h0 - inn[0]) + ' довше)' : '');
    const nx = m.find(z => z[0] > h0 && z[0] - h0 <= 1); if (nx) return 'Раніше графіка на ' + mn(nx[0] - h0) + ': за графіком відключення ' + f(nx[0]) + '–' + fe(nx[1]);
    return 'Позапланово: за графіком зараз відключення немає';
  }
  if (inn) return 'Раніше графіка: за графіком відключення до ' + fe(inn[1]);
  const pv = m.filter(z => z[1] <= h0 && h0 - z[1] <= 1.5).sort((a, b) => b[1] - a[1])[0];
  if (pv) return h0 - pv[1] > .25 ? 'За графіком увімкнення о ' + fe(pv[1]) + ', дали на ' + mn(h0 - pv[1]) + ' пізніше' : 'Як за графіком: відключення ' + f(pv[0]) + '–' + fe(pv[1]);
  return 'Відключення було позапланове';
}
// ручний режим з адмінки (аварійний): діє обмежений час, потім знову авто за датчиками
const forced = now => db.forceMode && now < db.forceMode.until ? db.forceMode : null;
function effMode(now) { const f = forced(now); if (f) return f.m;
  if (db.forceMode) { addFeed('Режим знову автоматичний', 'Ручний режим завершився, режим визначається за датчиками.'); db.forceMode = null; touch(); }
  return evalMode(now); }
const hmK = ts => { const o = lp(ts); return o.hour + ':' + o.minute; };
function setMode(m, now) {
  if (m === db.mode) return;
  const n0 = now; // справжній час виклику (now нижче може зсуватися для початку генератора)
  if ((m === 'unknown' || m === 'off') && (db.mode === 'city' || db.mode === 'gen') && !db.gapAcc) db.gapAcc = { from: db.mode, since: now, items: {} }; // початок провалу зв'язку
  // зв'язок з роутером зникає на ~1,5 хв після відключення міста: початок генератора ставимо за останнім пакетом датчика міста
  // повернення міста: D101 підключається ~3 хв, але квартирні датчики замовкли одночасно в момент перемикання — беремо цей час
  if (m === 'city' && db.mode !== 'city' && db.lastReal && db.lastReal.m === 'gen') { const from = db.lastReal.since, xs = [];
    for (const A of Object.values(db.apts)) { const L = A.last; if (!L) continue;
      if (now - L.ts > 30000 && L.ts > from && now - L.ts < 15 * 6e4) xs.push(L.ts); // ще мовчить
      else if (A.gap && A.gap.s > from && now - A.gap.e < 15 * 6e4 && now - A.gap.s < 15 * 6e4) xs.push(A.gap.s); } // уже повернувся після провалу
    if (xs.length) { xs.sort((a, b) => a - b); const t = xs[Math.floor(xs.length / 2)] + 2500; if (t < now && t > from) now = t; } }
  const cd = db.dev.city; if (m === 'gen' && db.mode !== 'gen' && !(db.lastReal && db.lastReal.m === 'gen') && cd && now - cd.ts >= CITY_STALE && cd.ts > (db.modeSince || 0) - 36e5) now = Math.min(now, cd.ts + 5000);
  const last = db.periods[db.periods.length - 1];
  if (last && last.src === 'city' && last.e != null && last.e > now) last.e = now;
  if (last && last.e == null) last.e = now;
  if (m === 'city' || m === 'gen') db.periods.push({ s: now, e: null, src: m });
  if (m === 'off' && db.mode !== 'unknown') { db.events.push({ ts: now, mode: m }); if (db.events.length > 300) db.events.shift(); }
  if (m === 'city' || m === 'gen') {
    const pr = db.lastReal; // останній відомий режим (пауза «невідомо» не скидає)
    if (pr && pr.m !== m) {
      db.events.push({ ts: now, mode: m }); if (db.events.length > 300) db.events.shift();
      {
        const pl = (n, a, b, c) => n + ' ' + (n % 10 === 1 && n % 100 !== 11 ? a : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? b : c), dur = ms => { const t = Math.max(0, Math.round(ms / 6e4)), d = Math.floor(t / 1440), h = Math.floor(t % 1440 / 60), mn = t % 60; return t ? [d && pl(d, 'день', 'дні', 'днів'), h && pl(h, 'година', 'години', 'годин'), mn && pl(mn, 'хвилина', 'хвилини', 'хвилин')].filter(Boolean).join(', ') : 'менше хвилини'; }, was = dur(now - pr.since), sn = k => schedNote(k, now);
        const msgM = m === 'gen' ? { title: '🔴 Світло зникло о ' + hmK(now), body: 'Працює генератор. Світло було ' + was + '.' + (offNote(now) ? '\n' + offNote(now) : ''), tag: 'mode', k: 'mode' } : { title: '🟢 Світло з’явилося о ' + hmK(now), body: 'Міська мережа. Світла не було ' + was + '.' + (onNote(now, pr.since) ? '\n' + onNote(now, pr.since) : ''), tag: 'mode', k: 'mode' };
        addFeed(msgM.title, msgM.body); if (Object.keys(db.subs || {}).length) { pushTo(x => !isNoGen(x.apt), msgM).catch(() => {});
          const msgN = { ...msgM, body: msgM.body.replace('Працює генератор. ', 'Світла немає. ').replace('Міська мережа. ', '') }; pushTo(x => isNoGen(x.apt), msgN).catch(() => {}); }
      }
    }
    if (!pr || pr.m !== m) { db.lastReal = { m, since: now }; for (const A of Object.values(db.apts)) A.sess = { since: now, base: A.c + A.g }; } // початок «сесії» місто/генератор
  }
  if (m === 'gen' || m === 'city') { // зв'язок відновився: якщо режим не змінювався, кВт·год провалу повертаємо в нього ж
    if (db.gapAcc) { const G = db.gapAcc, rev = m === G.from; delete db.gapAcc; if (rev) gapMove(G.items, true); db.gapPrev = { G, rev, until: n0 + 2 * 60000 }; }
    else if (db.gapPrev) { const P = db.gapPrev; delete db.gapPrev; if (n0 <= P.until) { const want = m === P.G.from; if (want !== P.rev) gapMove(P.G.items, want); } } // датчики квартир озвалися раніше за D101: короткий хибний режим і виправлення
  }
  // повернення після провалу зв'язку в той самий режим — той самий сеанс: час рахуємо від його справжнього початку
  db.mode = m; db.modeSince = (m === 'city' || m === 'gen') && db.lastReal && db.lastReal.m === m ? Math.min(now, db.lastReal.since) : now; touch();
}

function ingest(it, now) {
  let av = null;
  const dev = String(it.device || ''), ts = Math.min(+it.ts || now, now);
  if (dev === 'city' || dev === 'generator') {
    const arr = x => (Array.isArray(x) ? x : []).map(Number).filter(Number.isFinite);
    db.dev[dev] = { ts, p: +it.power_kw || 0, v: arr(it.voltage), e: +it.total_kwh || 0, c: arr(it.current), pk: arr(it.phase_kw), f: Number.isFinite(+it.freq) && it.freq != null ? +it.freq : null, pf: Number.isFinite(+it.pf) && it.pf != null ? +it.pf : null };
  } else if (dev.startsWith('apt:')) {
    const a = dev.slice(4).trim(); if (!a || a === DEMO_ID) return;
    const A = db.apts[a] || (db.apts[a] = { city0: 0, gen0: 0, c: 0, g: 0, d: {}, m: {} });
    const tot = +it.total_kwh, prev = A.last;
    if (prev && ts - prev.ts > 30000) A.gap = { s: prev.ts, e: ts }; // провал зв'язку квартири (напр. роутер перезавантажився при перемиканні джерела)
    let delta = 0, keepT = false; if (prev && Number.isFinite(tot) && tot >= prev.t) delta = tot - prev.t;
    // захист від збоїв лічильника: разове «падіння» ігноруємо (не міняємо базу); скидання лічильника приймаємо лише після 5 кадрів поспіль
    if (prev && Number.isFinite(tot) && tot < prev.t - 0.005) { A.lowN = (A.lowN || 0) + 1; if (A.lowN < 5) keepT = true; else A.lowN = 0; } else A.lowN = 0;
    // стрибок, неможливий фізично (понад 30 кВт за час між кадрами) — не записуємо як споживання
    if (prev && delta > 30 * (ts - prev.ts) / 36e5 + 0.02) { (db.glitch = db.glitch || []).push({ a, ts, delta: +delta.toFixed(3) }); if (db.glitch.length > 50) db.glitch.shift(); delta = 0; }
    if (prev && delta > 0 && ts - prev.ts > 10 * 6e4) { bookSpread(A, delta, prev.ts, ts); delta = 0; } // довге мовчання (понад 10 хв) — розкладаємо по часу; короткий провал (перемикання, роутер) — усе в поточний режим // датчик мовчав: розкладаємо накопичене по часу і режимах провалу
    const dk = dstr(ts), mk = dk.slice(0, 7), G = db.gapAcc; let k = db.mode === 'gen' ? 'g' : 'c';
    if (db.mode !== 'gen' && db.mode !== 'city' && G) { // провал зв'язку = джерело вже переключилося: був місто → пишемо генератору і навпаки (до GAP_INV_MIN хв)
      if (ts - G.since <= GAP_INV_MIN * 6e4) { k = G.from === 'city' ? 'g' : 'c'; if (delta > 0) { const ik = a + '|' + dk + '|' + mk + '|' + k; G.items[ik] = (G.items[ik] || 0) + delta; } }
      else k = G.from === 'city' ? 'c' : 'g';
    }
    A[k] += delta; (A.d[dk] = A.d[dk] || { c: 0, g: 0 })[k] += delta; (A.m[mk] = A.m[mk] || { c: 0, g: 0 })[k] += delta; if (k === 'c' && delta > 0 && isNight(ts)) A.cn = (A.cn || 0) + delta;
    { const ar = x => (Array.isArray(x) ? x : []).map(Number).filter(Number.isFinite); A.last = { ts, t: Number.isFinite(tot) && !keepT ? tot : (prev ? prev.t : 0), p: +it.power_kw || 0, v: ar(it.voltage), c: ar(it.current), pk: ar(it.phase_kw), f: Number.isFinite(+it.freq) && it.freq != null ? +it.freq : null, pf: Number.isFinite(+it.pf) && it.pf != null ? +it.pf : null }; }
    if (Array.isArray(it.voltage)) { const vv = it.voltage.map(Number).filter(Number.isFinite); av = [a, vv, ts]; }
    if (A.pkd !== dk) { A.pkd = dk; A.pkv = 0; } A.pkv = Math.max(A.pkv || 0, +it.power_kw || 0);
    { const hb = Math.floor(ts / 36e5) * 36e5, H = A.hh = A.hh || []; let L = H[H.length - 1]; if (!L || L[0] !== hb) { L = [hb, 0, 0, 0]; H.push(L); if (H.length > 1650) H.splice(0, H.length - 1650); }
      L[k === 'g' ? 2 : 1] = +(L[k === 'g' ? 2 : 1] + delta).toFixed(4); L[3] = Math.max(L[3], +(+it.power_kw || 0).toFixed(2)); if (db.mode === 'gen') L[4] = Math.max(L[4] || 0, +(+it.power_kw || 0).toFixed(2)); } // по годинах: [початок, місто, генератор, пік] за 60 днів
  } else return;
  db.lastIngest = now; touch(); setMode(effMode(now), now);
  if (av) vwatchApt(av[0], av[1], av[2]); // режим вже оновлено: джерело запису журналу = поточний режим
}

// ---------- стан для сторінки ----------
const cmpA = (x, y) => { const a = x.split('/').map(Number), b = y.split('/').map(Number); return (a[0] - b[0]) || (a[1] - b[1]) || 0; };
function hoursIn(from, to) {
  let c = 0, g = 0;
  for (const p of db.periods) { const s = Math.max(p.s, from), e = Math.min(p.e == null ? to : p.e, to); if (e > s) { if (p.src === 'city') c += (e - s) / 6e4; else g += (e - s) / 6e4; } }
  return { city: Math.round(c), gen: Math.round(g) };
}

function outStats(from, to) {
  let n = 0, sum = 0, mxO = 0, mxL = 0;
  for (const p of db.periods) { const s = Math.max(p.s, from), e = Math.min(p.e == null ? to : p.e, to); if (e - s < 6e4) continue; const m = (e - s) / 6e4; if (p.src === 'gen') { n++; sum += m; mxO = Math.max(mxO, m); } else mxL = Math.max(mxL, m); }
  return { n, avg: n ? Math.round(sum / n) : 0, mxO: Math.round(mxO), mxL: Math.round(mxL) };
}
function monthsInfo() {
  const ids = Object.keys(db.months).sort(), pay = [], cmp = [];
  ids.forEach((id, i) => {
    const d = db.months[id], nx = db.months[ids[i + 1]]; if (d.bal) return;
    cmp.push({ id, title: d.title, c: d.tot.c, m: d.tot.m, fuelL: d.fuelL, fuelCost: d.fuelCost, moto: d.moto, price: d.price, final: d.final, other: d.otherAll || 0 });
    let p = null; if (nx) { p = 0; const bm = new Map(nx.apts.map(x => [x.a, x])); for (const x of d.apts) { if (x.f === 'off') continue; const y = bm.get(x.a); if (y) p += y.b - x.r; } }
    pay.push({ id, title: d.title, mg: d.mg, pay: p == null ? null : Math.round(p), fuel: d.fuelCost || 0, other: d.otherAll || 0 });
  });
  return { pay: pay.slice(-6), cmp: cmp.slice(-6) };
}
const WD = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
function maskIp(ip) { ip = String(ip || ''); if (ip.includes(':') && !ip.includes('.')) return ip.split(':').slice(0, 2).join(':') + ':…'; const p = ip.replace('::ffff:', '').split('.'); return p.length === 4 ? p[0] + '.' + p[1] + '.*.*' : '—'; }
function logLogin(k, a, ok, ip) { db.logins.push({ ts: Date.now(), k, a, ok, ip: maskIp(ip) }); if (db.logins.length > 500) db.logins.splice(0, db.logins.length - 500); touch(); }
// ---------- «Енергія»: потік, фази, графік, обліки ----------
const HIST_STEP = 60000; // запис потужності раз на хвилину
// Показники будинку = сума/середнє по датчиках квартир (D103). Джерело (місто/генератор) визначає лише режим.
function aggHouse(now) {
  const L = Object.values(db.apts).map(A => A.last).filter(l => l && now - l.ts < STALE); if (!L.length) return null;
  const n = Math.max(0, ...L.map(l => Math.max(l.v.length, l.c.length, l.pk.length))), v = [], c = [], pk = []; let p = 0, fs = 0, fn = 0, pfs = 0, pfn = 0;
  for (let i = 0; i < n; i++) { const vs = L.map(l => l.v[i]).filter(Number.isFinite); v.push(vs.length ? +(vs.reduce((q, x) => q + x, 0) / vs.length).toFixed(1) : 0);
    c.push(+L.reduce((q, l) => q + (l.c[i] || 0), 0).toFixed(1)); pk.push(+L.reduce((q, l) => q + (Number.isFinite(l.pk[i]) ? l.pk[i] : (l.v[i] || 0) * (l.c[i] || 0) * (l.pf || 1) / 1000), 0).toFixed(2)); }
  for (const l of L) { p += l.p || 0; if (l.f != null) { fs += l.f; fn++; } if (l.pf != null) { pfs += l.pf; pfn++; } }
  return { v, c, pk, p: +p.toFixed(2), f: fn ? +(fs / fn).toFixed(2) : null, pf: pfn ? +(pfs / pfn).toFixed(2) : null, hasC: c.some(x => x > 0), n: L.length };
}
function genMeterOut(now) { // лічильник моточасів на панелі генератора: введене значення + моточаси за датчиками після введення
  const m = db.genMeter; if (!m) return null; const add = hoursIn(m.ts, now).gen / 60;
  return { v: m.v, ts: m.ts, cur: Math.round(m.v + add), now: Math.round((m.v + add) * 10) / 10, min: Math.round((m.v + add) * 60), addMin: Math.round(add * 60), add: Math.round(add * 10) / 10 };
}
const fuelCfg = () => { const c = db.refuelCfg || {}; const tank = Math.min(100, Math.max(1, +c.tank || 10)), warn = Math.min(tank, Math.max(0.5, +c.warn || 9)); return { tank, warn, apts: Array.isArray(c.apts) ? c.apts : [] }; };
function fuelOut(now) { // заправка: бак вистачає на N годин роботи генератора; рахуємо моточаси після позначки «заправлено»
  const r = db.refuel, c = fuelCfg(); if (!r) return { has: false, tank: c.tank, warn: c.warn, apts: c.apts };
  const run = Math.round((r.base || 0) + hoursIn(r.ts, now).gen), left = Math.max(0, Math.round(c.tank * 60 - run)), toWarn = Math.max(0, Math.round(c.warn * 60 - run));
  return { has: true, ts: r.ts, moto: r.moto, motoMin: r.motoMin, base: r.base || 0, run, left, toWarn, tank: c.tank, warn: c.warn, apts: c.apts, w: !!r.w, c: !!r.c };
}
function fuelFor(aptQ, now) { // що бачить квартира: чергова (duty) — банер і кнопка «Заправлено»; решта — лише години
  const f = fuelOut(now), demo = DEMO_ON && aptQ === DEMO_ID, duty = demo || (!!aptQ && f.apts.includes(aptQ));
  if (demo) return { has: true, run: 552, left: 48, tank: f.tank, warn: f.warn, need: true, crit: false, duty: true, demo: true };
  if (!f.has && !duty) return null;
  const need = !f.has || f.run >= f.warn * 60;
  return { has: f.has, run: f.run || 0, left: f.has ? f.left : null, tank: f.tank, warn: f.warn, need, crit: f.has && f.run >= f.tank * 60, duty, ts: f.ts || null, by: (db.refuel && db.refuel.by) || null };
}
function pushFuel(now) {
  const r = db.refuel; if (!r) return; const f = fuelOut(now), dd = m => { m = Math.max(0, Math.round(m)); return Math.floor(m / 60) + ' год ' + String(m % 60).padStart(2, '0') + ' хв'; };
  const go = (crit) => { const title = crit ? '⛽ Генератор: час заправляти!' : '⛽ Пора заправити генератор', body = crit ? 'Відпрацював ' + dd(f.run) + ' після заправки — бак на межі. Заправте якнайшвидше.' : 'Відпрацював ' + dd(f.run) + ' після заправки, бака вистачить ще ≈ ' + dd(f.left) + '.';
    const act = [{ action: 'refuel', title: '✅ Заправлено' }]; ownSend(title, body, { tag: 'fuel', actions: act, url: '/#sys' }); if (f.apts.length) pushTo(x => f.apts.includes(x.apt), { k: 'fuel', title, body, tag: 'fuel-' + (crit ? 'c' : 'w'), url: '/#sys', actions: act }).catch(() => {}); for (const a of f.apts) addFeed(title, body, a); };
  if (f.run >= f.tank * 60 && !r.c) { r.c = 1; r.w = 1; touch(); go(true); }
  else if (f.run >= f.warn * 60 && !r.w && !r.c) { r.w = 1; touch(); go(false); }
}
function sysData(now, mode, apts) {
  const td = dstr(now), mk = td.slice(0, 7), act = mode === 'gen' ? 'gen' : 'city', dev = db.dev[act === 'gen' ? 'generator' : 'city'];
  const ag = aggHouse(now), agOk = !!(ag && ag.c.length && ag.hasC), real = agOk || !!(dev && now - dev.ts < STALE && dev.c && dev.c.length);
  const capKw = GEN_KW;
  let v, c, pk, f, pf, p;
  if (agOk) { v = ag.v; c = ag.c; pk = ag.pk; f = ag.f; pf = ag.pf; p = ag.p || pk.reduce((q, x) => q + x, 0); }
  else if (real) { v = dev.v; c = dev.c; pk = dev.pk.length ? dev.pk : v.map((x, i) => x * (c[i] || 0) * (dev.pf || 1) / 1000); f = dev.f; pf = dev.pf; p = dev.p || pk.reduce((q, x) => q + x, 0); }
  else { const t = now / 6e4, w = [0, 1.7, 3.4];
    v = [0, 1, 2].map(i => +(228 + 2.5 * Math.sin(t / 7 + i)).toFixed(1)); c = [0, 1, 2].map(i => +(22 + 9 * Math.sin(t / 23 + w[i]) + 3 * Math.sin(t / 5 + i)).toFixed(1));
    pf = +(0.93 + 0.02 * Math.sin(t / 31)).toFixed(2); f = +(50 + 0.08 * Math.sin(t / 11)).toFixed(2); pk = v.map((x, i) => +(x * c[i] * pf / 1000).toFixed(2)); p = +pk.reduce((q, x) => q + x, 0).toFixed(1); }
  const sumD = (k, per) => Object.values(db.apts).reduce((q, a) => q + ((per === 'd' ? a.d[td] : a.m[mk]) || { c: 0, g: 0 })[k], 0);
  let en = { dc: sumD('c', 'd'), dg: sumD('g', 'd'), mc: sumD('c', 'm'), mg: sumD('g', 'm'), ac: apts.reduce((q, x) => q + x.city, 0), ag: apts.reduce((q, x) => q + x.gen, 0) };
  const enDemo = Object.values(en).every(x => !x);
  if (enDemo) { const h = hnow(now); en = { dc: +(h * 7.5).toFixed(1), dg: +(h * 3.1).toFixed(1), mc: 3920, mg: 2105, ac: 61400, ag: 38250 }; }
  const mo = db.months[Object.keys(db.months).filter(k => !db.months[k].bal).sort().pop() || ''] || null;
  let hist = db.hist.filter(h => h.t > now - 864e5).map(h => ({ t: h.t, p: h.p, m: h.m })), hDemo = false;
  if (hist.length < 6) { hDemo = true; hist = []; const segs = d => db.sched.days[d] || [];
    for (let t = Math.floor((now - 864e5) / HIST_STEP) * HIST_STEP; t <= now; t += HIST_STEP) { const h = hnow(t), dd = dstr(t), gen = segs(dd).some(q => q[0] <= h && h < q[1]);
      hist.push({ t, p: +Math.max(2, 17 + 9 * Math.sin((h - 9) / 24 * 6.283) + 3 * Math.sin(t / 2e6) + 2 * Math.sin(t / 7e5)).toFixed(1), m: gen ? 'gen' : 'city' }); } }
  hist = hist.filter(h => h.m === 'gen'); // у «Енергії» лише генератор
  const mN = mid(now), dpw = h => 17 + 9 * Math.sin((h - 9) / 24 * 6.283), cmp = { t: [], y: [] }, wk = [], mon = [];
  if (!hDemo) {
    for (const h of db.hist) { if (h.m !== 'gen') continue; if (h.t >= mN) cmp.t.push([+((h.t - mN) / 36e5).toFixed(2), h.p]); else if (h.t >= mN - 864e5) cmp.y.push([+((h.t - mN + 864e5) / 36e5).toFixed(2), h.p]); }
        const dm = {}; for (const x of db.histG) { const k = dstr(x.t); (dm[k] = dm[k] || []).push(x.p); }
    for (let i = 29; i >= 0; i--) { const k = dstr(now - i * 864e5), a = dm[k]; mon.push({ d: k.slice(8) + '.' + k.slice(5, 7), p: a ? +(a.reduce((q, z) => q + z, 0) / a.length).toFixed(1) : null }); }
  } else {
    const hh = hnow(now); for (let h = 0; h <= hh; h += 0.25) cmp.t.push([+h.toFixed(2), +(dpw(h) + 2 * Math.sin(h * 3)).toFixed(1)]); for (let h = 0; h <= 24; h += 0.25) cmp.y.push([+h.toFixed(2), +(dpw(h) * 1.08 + 2 * Math.sin(h * 2.3)).toFixed(1)]);
    for (let i = 29; i >= 0; i--) { const k = dstr(now - i * 864e5); mon.push({ d: k.slice(8) + '.' + k.slice(5, 7), p: +(15 + 4 * Math.sin(i / 3) + 4 * Math.sin(i * 1.7) + (i % 7 === 0 ? 3 : 0)).toFixed(1) }); }
  }
  const wkd = mon.slice(-7).map((m, i) => ({ d: WD[new Date(mid(now - (6 - i) * 864e5) + 12 * 36e5).getUTCDay()], p: m.p }));
  const gDays = []; for (let i = 6; i >= 0; i--) { const a = mid(now - i * 864e5), b = Math.min(a + 864e5, now); gDays.push({ d: WD[new Date(a + 12 * 36e5).getUTCDay()], min: b > a ? hoursIn(a, b).gen : 0 }); }
  const ghDemo = !db.periods.length, mAll = Object.values(db.months).filter(m => !m.bal), gh = { demo: ghDemo, days: ghDemo ? [150, 60, 210, 0, 95, 180, 75].map((min, i) => ({ d: gDays[i].d, min })) : gDays, last: mAll.length ? { title: mAll[mAll.length - 1].title, v: mAll[mAll.length - 1].moto } : null, all: mAll.reduce((q, m) => q + (m.moto || 0), 0), meter: genMeterOut(now) };
  return { cmp, wk: wkd, mo: mon, gh, demo: !real, enDemo, hDemo, src: act, p, capKw, loadPct: act === 'gen' ? Math.min(100, Math.round(p / capKw * 100)) : 0, phases: v.map((x, i) => { const sa = c.reduce((q, z) => q + z, 0), sk = pk.reduce((q, z) => q + z, 0); return { v: x, a: c[i] || 0, kw: pk[i] || 0, pct: sa ? Math.round((c[i] || 0) / sa * 100) : 0, kpct: sk ? Math.round((pk[i] || 0) / sk * 100) : 0 }; }), freq: f, pf, inputA: INPUT_A, en,
    tariff: mo ? mo.final : null, fuel: mo && mo.moto > 0 ? { lph: +(mo.fuelL / mo.moto).toFixed(1), price: mo.price } : null, hist };
}
function demoFeed(now) {
  const L = [[1.5, '🟢 Світло з’явилося', 'Міська мережа • світла не було 3 год 7 хв'], [4.6, '🔴 Світло зникло', 'Працює генератор • світло було 2 год 10 хв'], [7, '📅 Графік на завтра (черга 15.1)', '00:00–04:30 • 07:00–13:30 • 16:00–22:30'], [22, '🪫 Низький баланс', 'Баланс 450 грн. Поповніть рахунок.'], [26, '🟢 Світло з’явилося', 'Міська мережа • світла не було 2 год 30 хв'], [28.5, '🔴 Світло зникло', 'Працює генератор • світло було 5 год 20 хв'], [40, '⚠️ Напруга у квартирі', 'Просадка напруги: 198 В на фазі B • норма 207–253 В'], [47, '🟢 Світло з’явилося', 'Міська мережа • світла не було 6 год'], [53, '🔴 Світло зникло', 'Працює генератор • світло було 1 год 45 хв'], [60, '📢 Повідомлення адміністрації', 'Сьогодні роботи на генераторі, світла не буде з 14:00'], [72, '📅 Графік на завтра (черга 15.1)', '00:00–04:30 • 07:00–13:30'], [76, '🟢 Світло з’явилося', 'Міська мережа • світла не було 4 год 40 хв'], [79, '🔴 Світло зникло', 'Працює генератор • світло було 3 год 5 хв'], [98, '🧾 Розрахунок за листопад готовий', 'Документ завантажено, дивіться «Фінанси»'], [100, '🟢 Світло з’явилося', 'Міська мережа • світла не було 3 год 30 хв'], [104, '🔴 Світло зникло', 'Працює генератор • світло було 2 год 15 хв'], [120, '🚨 Напруга у квартирі', 'Зникла напруга на фазі C'], [125, '🟢 Світло з’явилося', 'Міська мережа • світла не було 5 год 10 хв'], [130, '🔴 Світло зникло', 'Працює генератор • світло було 4 год'], [150, '📅 Графік на завтра (черга 15.1)', '00:00–04:30 • 07:00–13:30 • 16:00–22:30']];
  const b = Math.floor(now / 6e5) * 6e5; return L.map(x => ({ ts: b - Math.round(x[0] * 36e5), t: x[1], b: x[2], demo: true }));
}
// закриті місяці квартири: спожито (генератор/місто) і показання генераторного лічильника на 1 число та на 1 число наступного
function monthsOf(A, curMk, n = 12) {
  if (!A) return []; const gNow = A.gen0 + A.g, cNow = A.city0 + A.c, ks = Object.keys(A.m || {}).sort(), out = [];
  for (const mk of ks.slice().reverse()) { if (mk >= curMk) continue;
    let gAfter = 0, cAfter = 0; for (const k of ks) if (k > mk) { gAfter += A.m[k].g; cAfter += A.m[k].c; }
    const z = A.m[mk], ge = gNow - gAfter, ce = cNow - cAfter;
    out.push({ mk, g: +z.g.toFixed(1), c: +z.c.toFixed(1), gs: +(ge - z.g).toFixed(1), ge: +ge.toFixed(1), cs: +(ce - z.c).toFixed(1), ce: +ce.toFixed(1) });
    if (out.length >= n) break; }
  return out;
}
const nextMk = mk => { const [y, m] = mk.split('-').map(Number); return m === 12 ? (y + 1) + '-01' : y + '-' + String(m + 1).padStart(2, '0'); };
const prevMk = mk => { const [y, m] = mk.split('-').map(Number); return m === 1 ? (y - 1) + '-12' : y + '-' + String(m - 1).padStart(2, '0'); };
function state(aptQ) {
  const now = Date.now(), td = dstr(now), yd = dstr(now - 864e5), tm = dstr(now + 864e5), mk = td.slice(0, 7), o = lp(now);
  const rowOf = (a, A) => {
    const fr = A.last && now - A.last.ts < STALE, d = A.d[td] || { c: 0, g: 0 }, y = A.d[yd] || { c: 0, g: 0 }, m = A.m[mk] || { c: 0, g: 0 };
    const nsp = A === db.demoApt ? () => 0.3 : nightSplit(A, now); return { a, sn: !!A.last, cur: fr ? A.last.p : 0, tcn: d.c * nsp('d'), mcn: m.c * nsp('m'), cityD: A === db.demoApt ? (A.city0 + A.c) * 0.7 : A.city0 + A.c - (A.cn || 0), cityN: A === db.demoApt ? (A.city0 + A.c) * 0.3 : (A.cityN0 || 0) + (A.cn || 0), tc: d.c, tg: d.g, today: d.c + d.g, yesterday: y.c + y.g, yc: y.c, yg: y.g, month: m.c + m.g, mc: m.c, mg: m.g, pk: A.pkd === td ? A.pkv || 0 : 0, city: A.city0 + A.c, gen: A.gen0 + A.g };
  };
  const apts = Object.keys(db.apts).sort(cmpA).map(a => rowOf(a, db.apts[a]));
  const isDemo = DEMO_ON && aptQ === DEMO_ID && db.demoApt, aptsOut = isDemo ? apts.concat({ ...rowOf(DEMO_ID, db.demoApt), demo: true }) : apts;
  const sum = k => apts.reduce((s, x) => s + x[k], 0);
  const gd = db.dev.generator, gFresh = gd && now - gd.ts < STALE;
  const genKw = db.mode === 'gen' ? (gFresh && gd.p > 0 ? gd.p : sum('cur')) : 0;
  const house = { cur: sum('cur'), today: sum('today'), month: sum('month'), tg: sum('tg'), mg: sum('mg'), load: Math.min(100, Math.round(genKw / GEN_KW * 100)) };
  const src = db.mode === 'gen' ? db.dev.generator : db.dev.city;
  const events = db.events.slice(-3).reverse().map(e => ({ ts: e.ts, mode: e.mode, text: e.mode === 'city' ? 'Повернулося міське світло' : e.mode === 'gen' ? 'Увімкнувся генератор' : 'Зникло міське світло' }));
  const A = isDemo ? db.demoApt : db.apts[aptQ]; let history = [], week = [];
  let mlog = monthsOf(A, mk, 999);
  // споживання квартири по годинах: сьогодні й учора
  const hrs = (() => { if (!A) return null; const days = [6, 5, 4, 3, 2, 1, 0].map(k => dstr(now - k * 864e5)), out = {}, cur = Math.floor(hnow(now)); days.forEach(d => out[d] = Array(24).fill(null));
    if (isDemo) { const prof = [.32,.28,.26,.25,.27,.35,.62,.95,.88,.7,.62,.66,.78,.7,.64,.69,.85,1.2,1.55,1.68,1.5,1.18,.82,.5], OUT = [[[2, 6], [13, 17]], [[9, 13], [19, 22]], [[0, 4], [11, 15]], [[6, 10], [16, 20]], [[3, 7], [14, 18]], [[8, 16], [20, 22]], [[6, 10]]];
      days.forEach((d, di) => { const last = di === 6;
        for (let h = 0; h < 24; h++) { if (last && h > cur) break; const w = prof[h] * (0.82 + 0.34 * Math.abs(Math.sin(h * 7.3 + di * 3.1))) * (di === 5 || di === 6 ? 1 : 0.9 + 0.2 * Math.abs(Math.sin(di))), gen = OUT[di].some(([a, b]) => h >= a && h < b), v = +(last && h === cur ? w * (hnow(now) - cur) : w).toFixed(2);
          out[d][h] = { c: gen ? 0 : v, g: gen ? v : 0, pk: +(w * 2.3 + .4).toFixed(1), pg: gen ? +(w * 2.3 + .4).toFixed(1) : 0 }; } });
      return { days, d: out, demo: true }; }
    for (const [t, c, g, pk, pg] of A.hh || []) { const d = dstr(t); if (!out[d]) continue; const h = Math.floor(hnow(t)), z = out[d][h] || (out[d][h] = { c: 0, g: 0, pk: 0 }); z.c += c; z.g += g; z.pk = Math.max(z.pk, pk); if (pg != null) z.pg = Math.max(z.pg || 0, pg); else if (c < 1e-3 && g > 0) z.pg = Math.max(z.pg || 0, pk); }
    const t0 = mid(now - 6 * 864e5); let prevM = null; for (const e of db.events) { if (e.ts >= t0) break; if (e.mode === 'city' || e.mode === 'gen') prevM = e.mode; }
    const ev = [...(prevM ? [{ ts: t0, m: prevM }] : []), ...db.events.filter(e => e.ts >= t0 && (e.mode === 'city' || e.mode === 'gen')).map(e => ({ ts: e.ts, m: e.mode }))];
    return { days, d: out, ev, ms: days.map(d => mid(new Date(d + 'T12:00:00Z').getTime())) }; })();
  if (isDemo) { mlog = []; let e = A.gen0 + A.g - ((A.m[mk] || { g: 0 }).g), k = mk; for (const g of [212, 168, 141, 96, 74, 118, 131, 88, 102, 187, 236, 248, 205, 159, 126, 83, 61, 97, 112, 79, 94, 171, 219, 231]) { k = prevMk(k); mlog.push({ mk: k, g, c: 0, gs: +(e - g).toFixed(1), ge: +e.toFixed(1), demo: true }); e -= g; } }
  if (A) for (let i = 6; i >= 0; i--) { const k = dstr(now - i * 864e5), z = A.d[k] || { c: 0, g: 0 }; week.push({ d: k.slice(8) + '.' + k.slice(5, 7), v: z.c + z.g, g: z.g }); }
  if (A) history = Object.keys(A.m).filter(k => k < mk).sort().reverse().slice(0, 3).map(k => ({ m: UKN[+k.slice(5) - 1] + ' ' + k.slice(0, 4), gen: A.m[k].g, city: A.m[k].c }));
  const srcSum = k => { let w = 0; for (let i = 0; i < 7; i++) w += (A.d[dstr(now - i * 864e5)] || { [k]: 0 })[k]; return { d: (A.d[td] || { [k]: 0 })[k], y: (A.d[yd] || { [k]: 0 })[k], w, m: (A.m[mk] || { [k]: 0 })[k], pm: (A.m[dstr(now - +o.day * 864e5).slice(0, 7)] || { [k]: 0 })[k] }; };
  let gen = null, cty = null, ctyN = null; if (A) { gen = srcSum('g'); cty = srcSum('c'); const nsp = isDemo ? () => 0.3 : nightSplit(A, now); ctyN = Object.fromEntries(Object.keys(cty).map(k => [k, cty[k] * nsp(k)])); }
  const pfDay = (label, k, a0) => { const b0 = a0 + 864e5, up = Math.min(24, Math.max(0, (Math.min(now, b0) - a0) / 36e5)), segs = db.sched.days[k] || null, fact = []; let fc = 0, fg = 0;
    for (const p of db.periods) { const s0 = Math.max(p.s, a0), e0 = Math.min(p.e == null ? now : p.e, b0, now); if (e0 > s0) { fact.push([+((s0 - a0) / 36e5).toFixed(3), +((e0 - a0) / 36e5).toFixed(3), p.src === 'city' ? 'c' : 'g']); if (p.src === 'city') fc += (e0 - s0) / 6e4; else fg += (e0 - s0) / 6e4; } }
    let demo = false, pl = segs;
    if (!db.periods.length) { demo = true; pl = segs || (k === td ? [[2, 6], [14, 18]] : [[8, 12], [20, 24]]); fact.length = 0; fc = 0; fg = 0;
      let cur = 0; const up0 = up, push = (x, y, c) => { const e = Math.min(y, up0); if (e > x) { fact.push([+x.toFixed(3), +e.toFixed(3), c]); if (c === 'c') fc += (e - x) * 60; else fg += (e - x) * 60; } };
      for (const z of pl.slice().sort((q, w) => q[0] - w[0])) { const x = Math.min(24, z[0] + 0.25), y = Math.min(24, z[1] - 0.2); push(cur, x, 'c'); push(x, Math.max(x, y), 'g'); cur = Math.max(cur, y); } push(cur, 24, 'c'); }
    const outIn = u => pl ? pl.reduce((q, z) => q + Math.max(0, Math.min(z[1], u) - Math.min(z[0], u)), 0) * 60 : 0;
    return { label, date: k, up: +up.toFixed(3), plan: pl, demo, fact, fc: Math.round(fc), fg: Math.round(fg), pOut: Math.round(outIn(24)), pOutU: Math.round(outIn(up)) }; };
  const pf = [pfDay('Сьогодні', td, mid(now)), pfDay('Вчора', yd, mid(now) - 864e5)];
  const dayOf = k => db.sched.days[k] ? { segs: db.sched.days[k], upd: (db.sched.pub || {})[k] || 0 } : null, lab = k => k.slice(8) + '.' + k.slice(5, 7);
  const t0m = mid(now) - (+o.day - 1) * 864e5, t0w = mid(now) - 6 * 864e5, t0y = mid(now) - 364 * 864e5;
  const lastD = mid(now) - +o.day * 864e5, pmId = dstr(lastD + 12 * 36e5).slice(0, 7), pmDays = +dstr(lastD + 12 * 36e5).slice(8), pmS = lastD - (pmDays - 1) * 864e5;
  let pmGen = hoursIn(pmS, t0m).gen; if (!pmGen && db.months[pmId] && db.months[pmId].moto) pmGen = Math.round(db.months[pmId].moto * 60);
  const hours = { day: hoursIn(mid(now), now), yd: hoursIn(mid(now) - 864e5, mid(now)), week: hoursIn(t0w, now), month: hoursIn(t0m, now), year: hoursIn(t0y, now), all: hoursIn(0, now), pm: { gen: pmGen, city: hoursIn(pmS, t0m).city } };
  if (isDemo && gen) for (const [hk, gk] of [['day', 'd'], ['yd', 'y'], ['week', 'w'], ['month', 'm']]) hours[hk] = { ...hours[hk], gen: Math.round(gen[gk] / 1.4 * 60) }; // демо: час роботи генератора узгоджений з демо-кВт·год
  const ldays = [6, 5, 4, 3, 2, 1, 0].map(k => { const a0 = mid(now) - k * 864e5, h = hoursIn(a0, Math.min(now, a0 + 864e5)); return { d: dstr(a0 + 12 * 36e5), c: h.city, g: h.gen }; }), obs = db.periods.length ? db.periods[0].s : null;
  const outs = { day: outStats(mid(now), now), week: outStats(t0w, now), month: outStats(t0m, now), year: outStats(t0y, now), all: outStats(0, now), demo: !db.periods.length };
  const sumD = (k, f) => { const z = A && A.d[k]; return z ? (f === 'c' ? z.c : f === 'g' ? z.g : z.c + z.g) : 0; }, cmp3 = f => ({ lw: sumD(dstr(now - 7 * 864e5), f), y1: sumD(yd, f), y8: sumD(dstr(now - 8 * 864e5), f) }),
    cmpD = A ? { ...cmp3(), c: cmp3('c'), g: cmp3('g'), wd: WD[new Date(mid(now) - 12 * 36e5).getUTCDay()] } : null;
  // Немає даних від датчиків: орієнтовно визначаємо джерело за графіком відключень
  let mode = db.mode, since = db.modeSince, est = false;
  if (!forced(now) && mode === 'unknown' && db.sched.days[td] && db.sched.days[td].length >= 0) {
    const segs = db.sched.days[td], h = hnow(now), m0 = mid(now), ys = db.sched.days[yd], yl = ys && ys[ys.length - 1], cur = segs.find(q => q[0] <= h && h < q[1]);
    est = true;
    if (cur) { mode = 'gen'; since = m0 + cur[0] * 3600e3; if (cur[0] === 0 && yl && yl[1] >= 24) since = m0 - (24 - yl[0]) * 3600e3; }
    else { mode = 'city'; const prev = segs.filter(q => q[1] <= h).pop(); since = prev ? m0 + prev[1] * 3600e3 : (yl && yl[1] < 24 ? m0 - (24 - yl[1]) * 3600e3 : m0); }
  }
  const mo = db.months[Object.keys(db.months).filter(k => !db.months[k].bal).sort().pop() || ''] || null;
  const month = mo ? { title: mo.title, mn: mo.mn, mg: mo.mg, nx: mo.nx, moto: mo.moto, fuelL: mo.fuelL, price: mo.price, fuelCost: mo.fuelCost, start: mo.start, final: mo.final, idle: mo.idle, idleApt: mo.idleApt, otherAll: mo.otherAll, otherApt: mo.otherApt, kwh: mo.tot ? mo.tot.c : 0, avgKw: mo.avgKw || (mo.moto && mo.tot ? +(mo.tot.c / mo.moto).toFixed(2) : 0), lph: mo.lph || (mo.moto ? +(mo.fuelL / mo.moto).toFixed(2) : 0), lpk: mo.lpk || (mo.tot && mo.tot.c ? +(mo.fuelL / mo.tot.c).toFixed(3) : 0) } : null;
  const avlog = ((A && A.vlog) || []).slice(-10).reverse().map(e => ({ s: e.s, e: e.e, k: e.k, ph: e.ph, v: e.v, src: e.src || 'city' }));
  if (isDemo && !avlog.length) [[3.2, 0.1, 'sag', 'B', 198, 'city'], [9.5, 0.05, 'swell', 'A', 257, 'generator'], [27, 0.3, 'sag', 'C', 187, 'city']].forEach(([ago, d, k, ph, v, src]) => avlog.push({ s: now - ago * 36e5, e: now - (ago - d) * 36e5, k, ph, v, src, demo: true }));
  const link = (() => { if (isDemo) return null; const all = [db.dev.city, ...Object.values(db.apts).map(x => x.last)].filter(x => x && x.ts), seen = Object.values(db.apts).some(x => x.last);
    if (seen && all.length && all.every(x => now - x.ts >= STALE)) return { house: true, since: Math.max(...all.map(x => x.ts)) };
    if (A && A.last && now - A.last.ts >= STALE) return { own: true, since: A.last.ts }; return null; })();
  const fm = forced(now);
  const sess = (() => { if (!A) return null;
    if (isDemo) return { m: mode === 'gen' ? 'gen' : 'city', kwh: +(Math.min(36e5 * 6, Math.max(0, now - (since || now))) / 36e5 * 0.85).toFixed(2) };
    const L = db.lastReal; if (!L || L.m !== mode) return null;
    if (A.sess && Math.abs(A.sess.since - L.since) <= 1000) return { m: L.m, since: L.since, kwh: +Math.max(0, A.c + A.g - A.sess.base).toFixed(3) };
    // сесія почалась до цього оновлення: оцінка з погодинних даних (година початку — пропорційно)
    let k = 0; for (const [t, c, g] of A.hh || []) { if (t + 36e5 <= L.since) continue; const v = c + g; k += t >= L.since ? v : v * (t + 36e5 - L.since) / 36e5; }
    return { m: L.m, since: L.since, kwh: +k.toFixed(3) }; })();
  return { ldays, obs, sess, forced: fm ? { m: fm.m, until: fm.until } : null, hrs, link, mlog, now: { ts: now, hour: hnow(now), date: td, dom: +o.day, tz: TZ, monthGen: UKG[+o.month - 1] }, mode, since, est, feed: [...db.feed, ...((aptQ && db.afeed[aptQ]) || []), ...(isDemo ? demoFeed(now) : [])].sort((p, q) => q.ts - p.ts).slice(0, 60), updated: isDemo ? now : db.lastIngest, genNom: GEN_KW, cityTariff: ctar().day, ctar: ctar(), apts: aptsOut, house, sys: sysData(now, mode, apts), voltage: (() => { if (isDemo) { const t = now / 1000; return [228, 231, 226].map((b, i) => Math.round(b + 2.2 * Math.sin(t / (9 + i * 3) + i * 2) + 1.3 * Math.sin(t / (2.3 + i)) )); } const own = A && A.last && now - A.last.ts < STALE && A.last.v && A.last.v.length ? A.last.v : null; if (own) return own; if (A) return []; const g = aggHouse(now); if (g && g.v.some(x => x > 0)) return g.v; return src && now - src.ts < STALE ? src.v : []; })(), ph: (() => { if (isDemo) { const t = now / 1000, k = [0.42, 1.18, 0.27].map((b, i) => Math.max(0.02, b + 0.12 * Math.sin(t / (7 + i * 2) + i) + 0.05 * Math.sin(t / (1.9 + i)))); return { a: k.map(x => Math.round(x * 1000 / 228 / 0.92 * 100) / 100), k: k.map(x => Math.round(x * 1000) / 1000) }; } const L = A && A.last; if (!L || now - L.ts >= STALE || !(L.c && L.c.length) ) return null; return { a: L.c, k: L.pk || [] }; })(), voltSrc: mode === 'gen' ? 'gen' : 'city', pf, fuel: fuelFor(aptQ, now), sensor: !!isDemo || !!(A && A.last), sensors: Object.values(db.apts).filter(x => x.last).length + (isDemo ? 1 : 0), hours, outs, cmpD, gen, cty, ctyN, fin: monthsInfo(), events, history, week, avlog, sched: { group: db.sched.group, prom: promNow(now, mode, since), emerg: { today: emergOn(td, now) }, today: dayOf(td), tomorrow: dayOf(tm), todayLabel: lab(td), tomorrowLabel: lab(tm) }, month };
}
function finance(apt) {
  const id = Object.keys(db.months).sort().pop(); if (!id) return null;
  if (apt === DEMO_ID && !DEMO_ON) return null;
  const dm = apt === DEMO_ID, { apts, ...month } = db.months[id], row = dm ? demoRowFor(db.months[id]) : apts.find(x => x.a === apt);
  if (!row) return null;
  const ids = Object.keys(db.months).sort(), hist = [];
  let br = null;
  for (const k of ids) { const d = db.months[k], x = dm ? demoRowFor(d) : d.apts.find(z => z.a === apt); if (!x) continue;
    hist.push({ id: k, title: d.title, b: x.b, bal: !!d.bal, ...(d.bal ? {} : { t: x.t || 0, c: x.c || 0, m: x.m || 0, o: x.o || 0 }) });
    if (!d.bal) { const idle = x.m > 0 && x.f !== 'off' ? Math.min(x.m, d.idleApt || 0) : 0; br = { title: d.title, c: x.c, el: x.m - idle, idle, o: x.o, t: x.t }; } }
  const lastFull = ids.filter(k => !db.months[k].bal).pop(), lx = lastFull && (dm ? demoRowFor(db.months[lastFull]) : db.months[lastFull].apts.find(z => z.a === apt));
  if (lx && lx.r != null && id === lastFull) hist.push({ id: 'end', title: 'після розрахунку', b: lx.r, bal: false, end: true });
  const lf = ids.filter(k => !db.months[k].bal).pop(), calc = lf ? (({ apts: _a, ...m }) => ({ ...m, kwh: m.tot ? m.tot.c : 0, avgKw: m.avgKw || (m.moto && m.tot ? +(m.tot.c / m.moto).toFixed(2) : 0), lph: m.lph || (m.moto ? +(m.fuelL / m.moto).toFixed(2) : 0), lpk: m.lpk || (m.tot && m.tot.c ? +(m.fuelL / m.tot.c).toFixed(3) : 0) }))(db.months[lf]) : null;
  return { month, row, apt, hist: hist.slice(-13), br, calc };
}

// ---------- PDF-розрахунок -> дані ----------
const N = s => parseInt(String(s).replace(/[\s ]/g, '').replace('−', '-'), 10);
const D2 = s => { const v = parseFloat(String(s).replace(/[\s\u00a0]/g, '').replace('−', '-').replace(',', '.')); return Number.isFinite(v) ? Math.round(v * 100) / 100 : NaN; };
const ne = (a, b) => Math.abs(a - b) > 0.02;
const Dc = s => parseFloat(String(s).replace(/[\s ]/g, '').replace(',', '.'));
function parseMonth(t) {
  const mm = t.match(/Расч[её]т за\s+([А-Яа-яЁё]+)\s+(\d{4})/);
  if (!mm) throw new Error('Не знайдено заголовок «Расчёт за <місяць> <рік>»');
  const mi = RU.indexOf(mm[1].toLowerCase()); if (mi < 0) throw new Error('Невідомий місяць: ' + mm[1]);
  const need = (re, fn) => { const m = t.match(re); if (!m) throw new Error('Не знайдено поле: ' + re.source.slice(0, 40)); return fn(m[1]); };
  const NUM = '(\\d[\\d\\u00a0 ]*\\d|\\d)';
  const moto = need(/МОТОЧАСЫ[\s\S]*?(\d[\d\s]*?)\s*ч(?=\s|$)/, N);
  let f = t.match(/(\d[\d\s]*?)\s*л\s+([\d,]+)\s*грн\/л\s+(\d[\d\s]*?)\s*грн/);
  if (!f) { const pr = t.match(/([\d,]+)\s*грн\/л/), li = t.match(/(\d[\d \u00a0]*\d|\d)\s*л(?=\s{2,})/), co = t.match(/л в час\s+(\d[\d \u00a0]*\d(?:,\d+)?)/); if (pr && li && co) f = [0, li[1], pr[1], Math.round(D2(co[1]))]; }
  if (!f) throw new Error('Не знайдено блок «Топливо»');
  const doc = { id: mm[2] + '-' + String(mi + 1).padStart(2, '0'), title: UKN[mi] + ' ' + mm[2], mn: UKN[mi].toLowerCase(), mg: UKG[mi], nx: UKN[(mi + 1) % 12].toLowerCase(), moto, fuelL: N(f[1]), price: Dc(f[2]), fuelCost: N(String(f[3]).replace(/,\d+$/, '')),
    start: need(/Начальная стоимость[^\d]*([\d,]+)/, Dc), idle: need(/Холостой ход, грн\/кВт·ч[^\d]*([\d,]+)/, Dc), final: need(/Конечная стоимость[^\d]*([\d,]+)/, Dc),
    idleApt: need(new RegExp('Холостой ход на квартиру[^\\d]*' + NUM), N), otherAll: need(new RegExp('Другие расходы, всего[^\\d]*' + NUM), N), otherApt: need(new RegExp('Другие расходы на квартиру[^\\d]*' + NUM), N), apts: [] };
  const o1 = re => { const m = t.match(re); return m ? Dc(m[1]) : null; };
  const avgKw = o1(/([\d,]+)\s*кВт\/ч/), lph = o1(/([\d,]+)\s*л в час/), lpk = o1(/([\d,]+)\s*л на кВт/);
  if (avgKw) doc.avgKw = avgKw; if (lph) doc.lph = lph; if (lpk) doc.lpk = lpk;
  let full = 0;
  for (const line of t.split(/\r?\n/)) {
    const m = line.match(/^\s*(\d{1,2})\s+(\d\/\d+)\s*(\([^)]*\))?\s+(.*)$/); if (!m) continue;
    const v = m[4].trim().split(/\s{2,}/).map(D2); if (![2, 4, 5, 8].includes(v.length) || v.some(x => !Number.isFinite(x))) continue;
    let [s, b, e, c, mo, o, tt, r] = v;
    if (v.length === 5) { [s, b, o, tt, r] = v; e = s; c = 0; mo = 0; }
    if (v.length < 8 && v.length !== 5) { if (v.length === 2) { e = s; c = 0; } mo = 0; o = 0; tt = 0; r = b; } else full++;
    doc.apts.push({ n: +m[1], a: m[2], f: m[3] ? (/А/.test(m[3]) ? 'A' : 'off') : '', s, b, e, c, m: mo, o, t: tt, r });
  }
  if (!doc.apts.length) throw new Error('Не знайдено рядки квартир');
  const act = doc.apts.filter(x => x.f !== 'off'), S = k => act.reduce((q, x) => q + x[k], 0);
  const S2 = k => Math.round(S(k) * 100) / 100; doc.tot = { s: S2('s'), b: S2('b'), e: S2('e'), c: S2('c'), m: S2('m'), o: S2('o'), t: S2('t'), r: S2('r') };
  const problems = []; doc.bal = full === 0;
  doc.apts.forEach(x => { if (ne(x.e - x.s, x.c)) problems.push(`${x.a}: показання ≠ споживання`); if (!doc.bal && ne(x.b - x.t, x.r)) problems.push(`${x.a}: баланс − до сплати ≠ залишок`); if (!doc.bal && ne(x.m + x.o, x.t)) problems.push(`${x.a}: за місяць + інші ≠ до сплати`); });
  const it = t.match(/Итого\s+(.*)/); if (it) { const v = it[1].trim().split(/\s{2,}/).map(D2); const k = ['s', 'b', 'e', 'c', 'm', 'o', 't', 'r']; if (v.length === 8) k.forEach((q, i) => { if (ne(v[i], doc.tot[q])) problems.push(`Разом «${q}»: у PDF ${v[i]}, за рядками ${doc.tot[q]}`); }); 
    if (doc.bal && v.length === 3) ['s', 'b', 'c'].forEach((q, i) => { if (ne(v[i], doc.tot[q])) problems.push(`Разом «${q}»: у PDF ${v[i]}, за рядками ${doc.tot[q]}`); }); }
  return { doc, problems };
}
function pdfText(buf) {
  return new Promise((ok, no) => {
    const f = path.join(os.tmpdir(), 'up-' + crypto.randomBytes(6).toString('hex') + '.pdf'); fs.writeFileSync(f, buf);
    execFile('pdftotext', ['-layout', f, '-'], { maxBuffer: 5e7 }, (e, out) => { fs.unlink(f, () => {}); e ? no(new Error('Не вдалося прочитати PDF (pdftotext): ' + e.message)) : ok(out); });
  });
}
function applyMonth(doc) {
  const had = db.months[doc.id]; db.months[doc.id] = doc; if (!doc.bal && !(had && !had.bal)) setTimeout(() => notifyCalc(doc), 500);
  for (const x of doc.apts) if (!db.apts[x.a]) db.apts[x.a] = { city0: 0, gen0: x.e, c: 0, g: 0, d: {}, m: {} };
  touch(); save();
}
// ---------- графік відключень (текст з бота) ----------
function parseSchedule(text, now) {
  const days = {}, y = dstr(now).slice(0, 4); let cur = null, group = null;
  for (const ln of text.split(/\r?\n/)) {
    const gm = ln.match(/груп[аи]\s*(\d+\.\d+)/i); if (gm) group = gm[1];
    const h = ln.match(/(Сьогодні|Сегодня|Завтра)[^\d]*(\d{1,2})\.(\d{1,2})/i);
    if (h) { cur = y + '-' + h[3].padStart(2, '0') + '-' + h[2].padStart(2, '0'); days[cur] = []; continue; }
    const m = ln.match(/(\d{1,2}):(\d{2})\s*[–—-]\s*(\d{1,2}):(\d{2})/);
    if (m && cur && !/🟢/.test(ln)) { const s = +m[1] + m[2] / 60; let e = +m[3] + m[4] / 60; if (e <= s) e = 24; days[cur].push([s, e]); }
  }
  for (const k of Object.keys(days)) days[k].sort((a, b) => a[0] - b[0]);
  return { days, group };
}

// ---------- авторизація ----------
const eq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const sig = s => crypto.createHmac('sha256', SECRET).update(s).digest('hex').slice(0, 32);
const mkTok = (k, v) => { const b = k + '|' + v + '|' + (Date.now() + 30 * 864e5); return b + '|' + sig(b); };
const chkTok = (t, k) => { if (!t) return null; const p = t.split('|'); if (p.length !== 4 || p[0] !== k || +p[2] < Date.now()) return null; return eq(sig(p.slice(0, 3).join('|')), p[3]) ? p[1] : null; };
const cookies = req => { const o = {}; (req.headers.cookie || '').split(';').forEach(c => { const i = c.indexOf('='); if (i > 0) { try { o[c.slice(0, i).trim()] = decodeURIComponent(c.slice(i + 1).trim()); } catch (e) {} } }); return o; };
const tries = new Map();
const limited = ip => { const n = Date.now(), a = (tries.get(ip) || []).filter(t => n - t < 6e5); a.push(n); tries.set(ip, a); return a.length > 10; };
const PK = (E.SECRET || ADMIN_PW) ? crypto.createHash('sha256').update('pin:' + (E.SECRET || ADMIN_PW)).digest() : null; // ключ для відновлюваної копії PIN (лише для показу в адмінці)
const pinEnc = p => { if (!PK) return undefined; const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', PK, iv), ct = Buffer.concat([c.update(String(p), 'utf8'), c.final()]); return iv.toString('hex') + '.' + c.getAuthTag().toString('hex') + '.' + ct.toString('hex'); };
const pinDec = r => { try { if (!PK || !r || !r.enc) return null; const [iv, tag, ct] = r.enc.split('.'), d = crypto.createDecipheriv('aes-256-gcm', PK, Buffer.from(iv, 'hex')); d.setAuthTag(Buffer.from(tag, 'hex')); return Buffer.concat([d.update(Buffer.from(ct, 'hex')), d.final()]).toString('utf8'); } catch (_) { return null; } };
const pinHash = (p, s) => crypto.scryptSync(String(p), s, 32).toString('hex');

// ---------- HTTP ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
function send(res, code, obj, headers) { res.writeHead(code, Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, headers || {})); res.end(JSON.stringify(obj)); }
function body(req, max) {
  return new Promise((ok, no) => { const ch = []; let n = 0; req.on('data', d => { n += d.length; if (n > max) { no(Object.assign(new Error('Файл завеликий'), { status: 413 })); req.destroy(); } else ch.push(d); }); req.on('end', () => ok(Buffer.concat(ch))); req.on('error', no); });
}
const json = async (req, max = 2e6) => { const b = await body(req, max); try { return JSON.parse(b.toString() || '{}'); } catch (e) { throw Object.assign(new Error('Некоректний JSON'), { status: 400 }); } };
function cookie(res, req, name, val, age) {
  const sec = (req.headers['x-forwarded-proto'] || '').includes('https') ? '; Secure' : '';
  res.setHeader('Set-Cookie', [...(res.getHeader('Set-Cookie') || []), `${name}=${encodeURIComponent(val)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${age}${sec}`]);
}
function serve(res, p) {
  const f = p === '/' ? '/index.html' : p === '/admin' ? '/admin.html' : p, fp = path.normalize(path.join(PUB, f));
  if (!fp.startsWith(PUB)) return send(res, 403, { error: 'forbidden' });
  if (PUB === __dirname && !PUB_OK.has(path.basename(fp))) { res.writeHead(404); return res.end('Not found'); }
  fs.readFile(fp, (e, d) => { if (e) { res.writeHead(404); return res.end('Not found'); } res.writeHead(200, { 'content-type': TYPES[path.extname(fp)] || 'application/octet-stream', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' }); res.end(d); });
}
// ---------- Web Push (VAPID + шифрування aes128gcm, без залежностей) ----------
db.subs = db.subs || {};
function vapid() {
  if (!db.vapid) { const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }), j = publicKey.export({ format: 'jwk' });
    db.vapid = { priv: privateKey.export({ type: 'pkcs8', format: 'pem' }), pub: Buffer.concat([Buffer.from([4]), Buffer.from(j.x, 'base64url'), Buffer.from(j.y, 'base64url')]).toString('base64url') }; touch(); save(); }
  return db.vapid;
}
const hk = (salt, ikm, info, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, n));
function pushEncrypt(payload, p256dh, authS) {
  const ua = Buffer.from(p256dh, 'base64url'), au = Buffer.from(authS, 'base64url'), e = crypto.createECDH('prime256v1'); e.generateKeys();
  const as = e.getPublicKey(), secret = e.computeSecret(ua), salt = crypto.randomBytes(16);
  const ikm = hk(au, secret, Buffer.concat([Buffer.from('WebPush: info\0'), ua, as]), 32);
  const cek = hk(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16), nonce = hk(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce), ct = Buffer.concat([c.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([as.length]), as, ct]);
}
function vapidAuth(endpoint) {
  const v = vapid(), b = o => Buffer.from(JSON.stringify(o)).toString('base64url'), data = b({ typ: 'JWT', alg: 'ES256' }) + '.' + b({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'mailto:' + (E.PUSH_CONTACT || 'admin@example.com') });
  const sg = crypto.sign('sha256', Buffer.from(data), { key: crypto.createPrivateKey(v.priv), dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `vapid t=${data}.${sg}, k=${v.pub}`;
}
async function pushOne(s, msg) {
  try {
    const r = await fetch(s.ep, { method: 'POST', headers: { Authorization: vapidAuth(s.ep), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(msg.ttl || 3600), Urgency: 'high' }, body: pushEncrypt(JSON.stringify({ title: msg.title, body: msg.body, tag: msg.tag, url: msg.url, actions: msg.actions }), s.p256dh, s.auth) });
    if (r.status === 404 || r.status === 410) { delete db.subs[s.ep]; touch(); return 'gone'; }
    return r.ok ? 'ok' : 'err ' + r.status + ' ' + (await r.text()).slice(0, 120);
  } catch (e) { return 'err ' + e.message; }
}
db.feed = db.feed || []; db.afeed = db.afeed || {};
// одноразова прив'язка датчиків (запит власника 19.12.2026): D101 1862274548 → місто, D103 1828738048 → кв. 2/34. Повторно не додається, якщо видалити в адмінці
// разове виправлення (20.12.2026): після довгого мовчання датчика все накопичене записалось у «місто» в момент повернення зв'язку
// разове виправлення (20.12.2026): розірвані кадри MQTT додали зайве — записано більше, ніж показав лічильник датчика
if (!db.fixSplit1) { const out = [], t0 = mid(Date.now()), yd = dstr(t0 - 864e5), td = dstr(Date.now());
  for (const [a, A] of Object.entries(db.apts)) { if (!A.last || !Number.isFinite(A.last.t) || !A.last.t) continue;
    let E = A.c + A.g - A.last.t; if (E < 1 || E > 80) continue; const E0 = E;
    const take = (dk, k) => { if (E <= 0) return; const D = A.d[dk]; if (!D) return; const v = Math.min(E, Math.max(0, D[k])); if (!v) return; D[k] -= v; A[k] -= v; const M = A.m[dk.slice(0, 7)]; if (M) M[k] -= v;
      let r = v; for (const H of (A.hh || []).filter(x => dstr(x[0]) === dk).sort((p, q) => q[k === 'g' ? 2 : 1] - p[k === 'g' ? 2 : 1])) { const j = k === 'g' ? 2 : 1, w = Math.min(r, H[j]); H[j] = +(H[j] - w).toFixed(4); r -= w; if (r <= 0) break; }
      if (A.sess && A.sess.since < t0 + 864e5 && dk === td && k === 'c') { /* сесія міста порахує сама */ } E -= v; };
    take(td, 'c'); take(yd, 'c'); take(yd, 'g'); take(td, 'g');
    out.push({ a, E: +E0.toFixed(2), left: +E.toFixed(2) }); }
  db.fixSplit1 = { ts: Date.now(), out }; dirty = true; }
if (!db.fixSpread1) { const now = Date.now(), out = [];
  for (const [a, A] of Object.entries(db.apts)) { const G = A.gap; if (!G || !A.last || G.e - G.s < 20 * 6e4 || now - G.e > 4 * 36e5) continue;
    const hb = Math.floor(G.e / 36e5) * 36e5, H = (A.hh || []).find(x => x[0] === hb); if (!H) continue;
    const after = Math.max(0, Math.min(now, hb + 36e5) - G.e) / 36e5 * (A.last.p || 0), D = Math.max(0, H[1] - after); if (D < 0.3) continue;
    const dk = dstr(G.e), mk = dk.slice(0, 7); A.c -= D; A.d[dk].c -= D; A.m[mk].c -= D; H[1] = +(H[1] - D).toFixed(4);
    bookSpread(A, D, G.s, G.e); out.push(a + ': ' + D.toFixed(2)); }
  db.fixSpread1 = { ts: now, out }; dirty = true; }
if (!db.resetKwh1) { const t = Date.now(), out = [];
  for (const [a, A] of Object.entries(db.apts)) { out.push({ a, c: +(A.c || 0).toFixed(2), g: +(A.g || 0).toFixed(2) }); A.c = 0; A.g = 0; A.d = {}; A.m = {}; A.hh = []; if (A.sess) A.sess = { since: A.sess.since, base: 0 }; delete A.gap; }
  (db.kwhLog = db.kwhLog || []).push({ ts: t, a: '*', note: 'обнулено кВт міста і генератора (на прохання)', out });
  db.resetKwh1 = { ts: t, out }; dirty = true; }
if (!db.cnInit1) { for (const A of Object.values(db.apts)) { let n = 0; for (const H of A.hh || []) if (H[1] > 0 && isNight(H[0])) n += H[1]; A.cn = +n.toFixed(4); } db.cnInit1 = Date.now(); dirty = true; }
if (!db.fixSeg1225) { const D = ((db.sched || {}).days || {})['2026-12-25']; if (D) for (const z of D) if (z[0] > 10.2 && z[0] < 10.4) z[0] = 10; db.fixSeg1225 = Date.now(); dirty = true; }
for (let i = 1; i < db.periods.length; i++) { const a = db.periods[i - 1], b = db.periods[i]; if (a.src === b.src && a.e != null && b.s < a.e) { b.s = b.e == null ? a.e : Math.min(a.e, b.e); dirty = true; } } // паузи генератора: однакові відрізки не накладаються
if (db.lastReal && db.lastReal.m === db.mode && db.lastReal.since < db.modeSince) { db.modeSince = db.lastReal.since; dirty = true; }
if (!db.ownFill1) { db.ownFill1 = 1; const P = db.periods || []; // минулі перерви зв'язку (≥10 хв) за 3 дні — у стрічку подій заднім числом
  for (let i = 1; i < P.length; i++) { const a = P[i - 1].e, b = P[i].s; if (a == null || b - a < 7 * 6e4 || a < Date.now() - 3 * 864e5) continue; db.feed.push({ ts: a, t: '📵 Немає даних від датчиків', b: 'Статистика за цей час може бути неповною.' }, { ts: b, t: '✅ Дані від датчиків відновилися', b: 'Перерва тривала близько ' + Math.round((b - a) / 6e4) + ' хв.' }); console.log('GAP ' + new Date(a).toISOString() + ' ' + new Date(b).toISOString()); }
  db.feed.sort((x, y) => x.ts - y.ts); while (db.feed.length > 50) db.feed.shift(); dirty = true; }
if (!db.tgOff1) { const td = dstr(Date.now()), L = db.schedLog || [], S = db.sched, bad = []; // канал зламано: графіки, які приніс лише він і «Ясно» не підтвердило, прибираємо — «Ясно» завантажить свої
  for (const d of Object.keys(S.days || {})) if (d >= td && L.some(x => x.date === d && x.first && x.first.src === 'tg' && !x.second)) { bad.push(d); delete S.days[d]; if (S.pub) delete S.pub[d]; }
  db.schedLog = L.filter(x => x.first && x.first.src === 'yasno' || x.second); delete db.auto; delete db.schedIds; db.tgOff1 = { ts: Date.now(), bad }; dirty = true; }
if (!db.seedDev1) { db.mqttDevs = db.mqttDevs || {}; const t = Date.now();
  if (!db.mqttDevs['1862274548']) db.mqttDevs['1862274548'] = { role: 'city', apt: '', ts: t };
  if (db.apts['2/34'] && !db.mqttDevs['1828738048']) db.mqttDevs['1828738048'] = { role: 'apt', apt: '2/34', ts: t };
  db.seedDev1 = !!db.apts['2/34']; dirty = true; }
function addFeed(t, b, apt) { const L = apt ? (db.afeed[apt] = db.afeed[apt] || []) : db.feed; L.push({ ts: Date.now(), t, b }); if (L.length > (apt ? 20 : 50)) L.shift(); touch(); }
const PUSH_KINDS = { mode: 'Світло зникло / з’явилося', sched: 'Новий графік і зміни в ньому', soon: 'За 30 хвилин до відключення', fuel: 'Пора заправити генератор', bal: 'Низький баланс', calc: 'Новий розрахунок за місяць', msg: 'Повідомлення від адміністратора', volt: 'Напруга у квартирі: просадка, стрибок, зникла фаза' };
const fmtN = n => Math.round(n).toLocaleString('uk-UA').replace(/ /g, ' ');
const hhmm = h => { const t = Math.round(h * 60); return String(Math.floor(t / 60) % 24 || (t >= 1440 ? 24 : 0)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); };
const inQuiet = (q, now) => { if (!q || !q.on) return false; const h = Math.floor(hnow(now)), f = +q.from, t = +q.to; return f === t ? false : f < t ? h >= f && h < t : h >= f || h < t; };
const NOGEN_SKIP = ['fuel', 'bal', 'calc', 'volt'];
const wantsPush = (s, k) => !(isNoGen(s.apt) && NOGEN_SKIP.includes(k)) && (!k || !s.prefs || s.prefs[k] !== false) && (k === 'own' || !inQuiet(s.quiet, Date.now()));
async function pushTo(pred, msg) { const res = []; for (const s of Object.values(db.subs).filter(x => pred(x) && wantsPush(x, msg.k))) res.push(await pushOne(s, msg)); return res; }
async function pushEach(kind, fn) { let n = 0; for (const s of Object.values(db.subs)) { if (!wantsPush(s, kind)) continue; const m = fn(s); if (!m) continue; await pushOne(s, { ...m, k: kind }); n++; } return n; }
const curBal = a => { const id = Object.keys(db.months).sort().pop(), d = id && db.months[id]; if (!d) return null; const x = a === DEMO_ID ? demoRowFor(d) : d.apts.find(z => z.a === a); return x ? (d.bal ? x.b : x.r) : null; };
function notifyCalc(doc) {
  db.calcN = db.calcN || {}; if (db.calcN[doc.id]) return; db.calcN[doc.id] = true; addFeed('🧾 Розрахунок за ' + (doc.mn || doc.title) + ' готовий', 'Документ завантажено, дивіться «Фінанси»');
  pushEach('calc', s => { const x = s.apt === DEMO_ID ? demoRowFor(doc) : doc.apts.find(z => z.a === s.apt); return x ? { title: '🧾 Розрахунок за ' + (doc.mn || doc.title) + ' готовий', body: 'До сплати ' + fmtN(x.t) + ' грн • баланс після розрахунку ' + fmtN(x.r) + ' грн', tag: 'calc' } : null; }).catch(() => {});
}
const fmtSegs = sg => sg && sg.length ? sg.map(q => hhmm(q[0]) + '–' + hhmm(q[1])).join(' • ') : 'відключень немає';
function notifySched(dates, now, prev) { // prev: {дата: попередні інтервали}; якщо графік дня вже сповіщали, а він змінився: «Зміна в графіку»
  db.sched.notified = db.sched.notified || {}; const td = dstr(now), tm = dstr(now + 864e5); prev = prev || {};
  for (const d of dates) { if (d !== td && d !== tm) continue; const sg = db.sched.days[d] || [], day = d === tm ? 'завтра' : 'сьогодні', was = db.sched.notified[d];
    if (was) { // уже сповіщали про цей день: пишемо лише про реальну зміну інтервалів
      const pv = prev[d], h = d === td ? hnow(now) : -1, fut = l => JSON.stringify(l.filter(z => z[1] > h).map(z => [Math.max(z[0], h), z[1]])); if (!pv || fut(pv) === fut(sg)) continue; // уточнення минулих годин — без сповіщення
      const body = 'Тепер: ' + fmtSegs(sg) + ' • було: ' + fmtSegs(pv), title = '🔄 Зміна в графіку на ' + day + ' (черга ' + db.sched.group + ')';
      addFeed(title, body); pushTo(() => true, { k: 'sched', title, body, tag: 'sched-chg-' + d }).catch(() => {}); continue; }
    db.sched.notified[d] = true;
    addFeed('📅 Графік на ' + day + ' (черга ' + db.sched.group + ')', fmtSegs(sg).replace(/^в/, 'В'));
    pushTo(() => true, { k: 'sched', title: '📅 Графік на ' + day + ' (черга ' + db.sched.group + ')', body: fmtSegs(sg).replace(/^в/, 'В'), tag: 'sched' }).catch(() => {}); }
  for (const k of Object.keys(db.sched.notified)) if (k < dstr(now - 3 * 864e5)) delete db.sched.notified[k];
}
function pushSoon(now) {
  db.sched.soon = db.sched.soon || {}; const td = dstr(now), tm = dstr(now + 864e5), yd = dstr(now - 864e5);
  for (const [d, base] of [[td, mid(now)], [tm, mid(now) + 864e5]]) { const sg = db.sched.days[d] || [], prevD = db.sched.days[d === td ? yd : td] || [];
    if (emergOn(td, now)) continue; // графік не діє — не попереджаємо за ним
    for (const q of sg) { const t = base + q[0] * 36e5, key = d + '|' + q[0];
      if (db.sched.soon[key] || !(now >= t - 30 * 6e4 && now < t)) continue;
      if (q[0] === 0 && prevD.length && prevD[prevD.length - 1][1] >= 24) continue;
      db.sched.soon[key] = true;
      { const b0 = 'Через ' + Math.max(1, Math.round((t - now) / 6e4)) + ' хв за графіком (о ' + hhmm(q[0]) + ')'; pushTo(x => !isNoGen(x.apt), { k: 'soon', title: '⏰ Скоро відключення', body: b0 + ' • генератор ' + hhmm(q[0]) + '–' + hhmm(q[1]), tag: 'soon' }).catch(() => {}); pushTo(x => isNoGen(x.apt), { k: 'soon', title: '⏰ Скоро відключення', body: b0 + ' • без світла ' + hhmm(q[0]) + '–' + hhmm(q[1]), tag: 'soon' }).catch(() => {}); } touch(); } }
  for (const k of Object.keys(db.sched.soon)) if (k.slice(0, 10) < yd) delete db.sched.soon[k];
}
const vaOpen = {};
function vwatchApt(a, vs, ts) {
  const A = a === DEMO_ID ? db.demoApt : db.apts[a]; if (!A || !vs.length) return; const mx = Math.max(...vs);
  vs.forEach((x, i) => {
    const key = a + '#' + i; let k = null;
    if (x < 50 && mx > 150) k = 'loss'; else if (x >= 50 && x < 207) k = 'sag'; else if (x > 253) k = 'swell';
    const o = vaOpen[key];
    if (o && (!k || k !== o.k)) { o.e = ts; delete vaOpen[key]; }
    if (k && !vaOpen[key]) {
      const ph = vs.length > 1 ? 'ABC'[i] : '', mm = db.mode === 'gen' || db.mode === 'city' ? db.mode : (db.lastReal ? db.lastReal.m : 'city'), e = { s: ts, e: null, k, ph, v: x, src: mm === 'gen' ? 'generator' : 'city' }; A.vlog = A.vlog || []; A.vlog.push(e); if (A.vlog.length > 30) A.vlog.shift(); vaOpen[key] = e; touch();
      if (k === 'loss' || !A.vpN || ts - A.vpN > 30 * 6e4) { A.vpN = ts; const pf = ph ? ' на фазі ' + ph : '';
        const vm = { k: 'volt', title: (k === 'loss' ? '🚨 ' : '⚠️ ') + 'Напруга у квартирі', body: k === 'loss' ? 'Зникла напруга' + pf : (k === 'sag' ? 'Просадка напруги: ' : 'Підвищена напруга: ') + Math.round(x) + ' В' + pf + ' • норма 207–253 В', tag: 'volt' };
        addFeed(vm.title, vm.body, a); pushTo(s => s.apt === a, vm).catch(() => {}); }
    }
  });
}
const ownLog = (t, b) => { const L = db.ownLog = db.ownLog || []; L.push({ ts: Date.now(), t, b }); if (L.length > 40) L.shift(); touch(); }; // журнал службових сповіщень (адмінка)
const ownSend = (title, body, x) => ownLog(title, body) || pushTo(s => s.owner, { k: 'own', title, body, tag: 'own', ...(x || {}) }).catch(() => {});
let ownSince = Date.now();
function pushOwner(now) {
  db.own = db.own || { apt: {} }; db.own.apt = db.own.apt || {};
  const li = db.lastIngest || 0, N = (+E.OWNER_STALE_MIN || 10) * 6e4; if (!li) return;
  const gap = now - li;
  if (gap >= N && !db.own.down) { db.own.down = now; touch(); ownSend('📵 Немає даних від датчиків', 'Жодних даних уже ' + Math.round(gap / 6e4) + ' хв. Перевірте інтернет і роутер у будинку'); addFeed('📵 Немає даних від датчиків', 'Останні дані — о ' + hmK(li) + '. Статистика за цей час може бути неповною.'); }
  else if (gap < 2 * 6e4 && db.own.down) { const d = now - db.own.down; delete db.own.down; ownSince = now; touch(); ownSend('✅ Дані відновилися', 'Датчики знову на зв’язку (перерва ' + Math.round(d / 6e4 + N / 6e4) + ' хв)'); addFeed('✅ Дані від датчиків відновилися', 'Перерва тривала ' + Math.round(d / 6e4 + N / 6e4) + ' хв.'); }
  if (gap < 2 * 6e4 && now - ownSince > N) { const sil = []; for (const [a, A] of Object.entries(db.apts)) if (A.last && now - A.last.ts >= N && now - (db.own.apt[a] || 0) > 6 * 36e5) { sil.push(a); db.own.apt[a] = now; (db.own.sil = db.own.sil || {})[a] = A.last.ts; addFeed('🔌 Немає даних з датчика квартири', 'Останні дані — о ' + hmK(A.last.ts) + '.', a); }
    for (const [a, t0] of Object.entries(db.own.sil || {})) { const A = db.apts[a]; if (A && A.last && now - A.last.ts < 6e4 && A.last.ts > t0) { const m = Math.round((A.last.ts - t0) / 6e4), t = '✅ Датчик квартири знову на зв’язку', b = 'Перерва тривала близько ' + m + ' хв.'; delete db.own.sil[a]; addFeed(t, b, a); ownLog(t, 'Кв. ' + a + '. ' + b); } }
    if (sil.length) { touch(); ownSend('🔌 Квартира без даних', (sil.length > 4 ? sil.slice(0, 4).join(', ') + ' та ще ' + (sil.length - 4) : sil.join(', ')) + ' — немає даних понад ' + Math.round(N / 6e4) + ' хв'); } }
}
function pushBalance(now) {
  const td = dstr(now); if (db.balDay === td || hnow(now) < 10) return; db.balDay = td; db.balN = db.balN || {}; touch();
  const lim = +E.BAL_WARN || 1000;
  for (const a of new Set(Object.values(db.subs).map(s => s.apt).filter(Boolean))) { const b = curBal(a); if (b == null || b >= lim || now - (db.balN[a] || 0) < 3 * 864e5) continue; db.balN[a] = now; const bm = { k: 'bal', title: b < 0 ? '💸 Борг за генератор' : '🪫 Низький баланс', body: (b < 0 ? 'Борг ' : 'Баланс ') + fmtN(Math.abs(b)) + ' грн. Поповніть рахунок.', tag: 'bal' };
    addFeed(bm.title, bm.body, a); pushTo(s => s.apt === a, bm).catch(() => {}); }
}

async function handle(req, res) {
  const u = new URL(req.url, 'http://x'), p = u.pathname, M = req.method, ck = cookies(req);
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress;
  const isAdm = () => chkTok(ck.adm, 'adm') === '1';
  if (p === '/health') return send(res, 200, { ok: true, mode: db.mode });
  if (p === '/api/refuel' && M === 'POST') { // «Заправлено» — чергова квартира (кабінет/пуш) або адмін
    const now = Date.now(), me = chkTok(ck.apt, 'apt'), who = isAdm() ? 'admin' : me;
    if (!who) return send(res, 401, { error: 'login' });
    if (who === DEMO_ID) return send(res, 200, { ok: true, demo: true });
    if (who !== 'admin' && !fuelCfg().apts.includes(who)) return send(res, 403, { error: 'not duty' });
    db.refuel = { ts: now, base: 0, w: 0, c: 0, motoMin: (genMeterOut(now) || {}).min, by: who === 'admin' ? 'admin' : who }; addFeed('⛽ Генератор заправлено', who === 'admin' ? 'Відмітив адміністратор.' : 'Відмітила кв. ' + who + '.'); if (who !== 'admin') ownSend('⛽ Генератор заправлено', 'Відмітила кв. ' + who + '. Відлік до наступної заправки почато.', { tag: 'fuel' }); touch();
    return send(res, 200, { ok: true });
  }
  if (p === '/api/push/key' && M === 'GET') return send(res, 200, { key: vapid().pub });
  if (p.startsWith('/api/push/') && M === 'POST') {
    const me = chkTok(ck.apt, 'apt'), b = await json(req); if (!me && !isAdm() && b.apt !== GUEST) return send(res, 401, { error: 'login' });
    if (p === '/api/push/sub') { const s = b.sub || {}, k = s.keys || {}; if (!/^https:\/\//.test(s.endpoint || '') || !k.p256dh || !k.auth) return send(res, 400, { error: 'bad sub' });
      const old = db.subs[s.endpoint] || {}; db.subs[s.endpoint] = { ...old, ep: s.endpoint, p256dh: k.p256dh, auth: k.auth, apt: me || String(b.apt || ''), ts: Date.now() }; touch(); save(); return send(res, 200, { ok: true }); }
    if (p === '/api/push/prefs') { const s = db.subs[b.endpoint]; if (!s || (me && s.apt !== me)) return send(res, 404, { error: 'no sub' }); if (b.prefs && typeof b.prefs === 'object') { s.prefs = {}; for (const k of Object.keys(PUSH_KINDS)) s.prefs[k] = b.prefs[k] !== false; touch(); save(); } if (b.quiet && typeof b.quiet === 'object') { const hh = x => Math.min(23, Math.max(0, parseInt(x, 10) || 0)); s.quiet = { on: !!b.quiet.on, from: hh(b.quiet.from), to: hh(b.quiet.to) }; touch(); save(); } return send(res, 200, { quiet: s.quiet || { on: false, from: 23, to: 8 }, prefs: Object.fromEntries(Object.keys(PUSH_KINDS).map(k => [k, !s.prefs || s.prefs[k] !== false])), kinds: PUSH_KINDS }); }
    if (p === '/api/push/unsub') { delete db.subs[b.endpoint]; touch(); save(); return send(res, 200, { ok: true }); }
    if (p === '/api/push/test' && b.all) {
      const s0 = db.subs[b.endpoint]; if (!s0 || (me && s0.apt !== me)) return send(res, 404, { error: 'no sub' });
      const tn = Date.now(), L = [['🔴 Світло зникло о ' + hmK(tn - 6e4), 'Працює генератор. Світло було 2 год 10 хв.\nЯк за графіком: відключення 17:00–24:00'], ['🟢 Світло з’явилося о ' + hmK(tn), 'Міська мережа. Світла не було 3 год 7 хв.\nЗа графіком увімкнення о 14:00, дали на 40 хв пізніше'], ['📅 Графік на завтра (черга ' + db.sched.group + ')', '00:00–04:30 • 07:00–13:30 • 16:00–22:30'], ['⏰ Скоро відключення', 'Через 30 хв за графіком (о 07:00) • генератор 07:00–13:30'], ['🪫 Низький баланс', 'Баланс 450 грн. Поповніть рахунок.'], ['💸 Борг за генератор', 'Борг 1 420 грн. Поповніть рахунок.'], ['🧾 Розрахунок за грудень готовий', 'До сплати 15 420 грн • баланс після розрахунку 4 580 грн'], ['⚠️ Напруга у квартирі', 'Просадка напруги: 198 В на фазі B • норма 207–253 В'], ['⚠️ Напруга у квартирі', 'Підвищена напруга: 259 В на фазі A • норма 207–253 В'], ['🚨 Напруга у квартирі', 'Зникла напруга на фазі C'], ['📢 Світло Комфорт', 'Сьогодні роботи на генераторі, світла не буде з 14:00']];
      if (s0.owner) L.push(['📵 Немає даних від датчиків', 'Жодних даних уже 11 хв. Перевірте інтернет і роутер у будинку'], ['✅ Дані відновилися', 'Датчики знову на зв’язку (перерва 12 хв)'], ['🔌 Квартира без даних', '2/2 — немає даних понад 10 хв']);
      const d = Math.min(30, +b.delay || 0) * 1000; L.forEach((m, i) => setTimeout(() => pushOne(db.subs[b.endpoint] || s0, { title: m[0], body: m[1], tag: 'demo' + i, ttl: 300 }).catch(() => {}), d + i * 2500));
      return send(res, 200, { ok: true, delayed: true, n: L.length });
    }
    if (p === '/api/push/test' && +b.delay > 0) { const d = Math.min(30, +b.delay) * 1000; setTimeout(() => { const s1 = db.subs[b.endpoint]; if (s1 && (!me || s1.apt === me)) pushOne(s1, { title: 'Світло Комфорт', body: 'Тест у фоні: сповіщення працює, коли застосунок закритий ✅', tag: 'test', ttl: 300 }).catch(() => {}); }, d); return send(res, 200, { ok: true, delayed: true }); }
    if (p === '/api/push/test') { const s1 = db.subs[b.endpoint]; if (!s1 || (me && s1.apt !== me)) return send(res, 404, { error: 'no sub' }); const r = [await pushOne(s1, { title: 'Світло Комфорт', body: 'Тестове сповіщення працює ✅', tag: 'test', ttl: 300 })]; return send(res, 200, { ok: r[0] === 'ok', r }); }
  }
  if (p === '/api/apts' && M === 'GET') return send(res, 200, { apts: Object.keys(db.apts).sort(cmpA).concat(DEMO_ON ? [DEMO_ID, DEMO2] : []) });
  if (p === '/api/state' && M === 'GET') {
    const me = chkTok(ck.apt, 'apt'), adm = isAdm();
    if (!me && u.searchParams.get('apt') === GUEST) { const st = state(null); for (const k of ['apts', 'house', 'fuel', 'mlog', 'hrs', 'sess', 'voltage', 'ph', 'pf_apt']) delete st[k]; st.apts = []; st.me = null; st.guest = true; st.nogen = true; return send(res, 200, st); }
    if (!me && !adm) return send(res, 401, { error: 'login' });
    const q = me || u.searchParams.get('apt'), d2 = DEMO_ON && q === DEMO2, st = state(d2 ? DEMO_ID : q); st.me = me || null; st.admin = adm; st.nogen = isNoGen(q); if (d2) { st.demo2 = true; st.apts = st.apts.map(x => x.a === DEMO_ID ? { ...x, a: DEMO2 } : x); } return send(res, 200, st);
  }
  if (p === '/api/ingest' && M === 'POST') {
    if (!INGEST_KEY || !eq(req.headers['x-api-key'] || '', INGEST_KEY)) return send(res, 401, { error: 'bad key' });
    const b = await json(req, 1e6), now = Date.now(); (Array.isArray(b) ? b : [b]).forEach(i => ingest(i, now)); return send(res, 200, { ok: true, mode: db.mode });
  }
  if (p === '/api/login' && M === 'POST') {
    if (limited(ip)) return send(res, 429, { error: 'too many' });
    const b = await json(req); if (!ADMIN_PW || !eq(b.password || '', ADMIN_PW)) { logLogin('adm', '', false, ip); return send(res, 401, { error: 'bad password' }); }
    logLogin('adm', '', true, ip);
    cookie(res, req, 'adm', mkTok('adm', '1'), 30 * 86400); return send(res, 200, { ok: true });
  }
  if (p === '/api/apt-login' && M === 'POST') {
    if (limited(ip)) return send(res, 429, { error: 'too many' });
    const b = await json(req), r = db.pins[b.apt];
    if (!r || !eq(pinHash(b.pin || '', r.salt), r.hash)) { logLogin('apt', String(b.apt || '').slice(0, 12), false, ip); return send(res, 401, { error: 'bad pin' }); }
    logLogin('apt', b.apt, true, ip);
    cookie(res, req, 'apt', mkTok('apt', b.apt), 30 * 86400); return send(res, 200, { ok: true });
  }
  if (p === '/api/logout' && M === 'POST') { cookie(res, req, 'apt', '', 0); cookie(res, req, 'adm', '', 0); return send(res, 200, { ok: true }); }
  if (p === '/api/finance' && M === 'GET') {
    const apt = u.searchParams.get('apt') || '';
    if (!isAdm() && chkTok(ck.apt, 'apt') !== apt) return send(res, 401, { error: 'login' });
    const f = finance(apt); return f ? send(res, 200, f) : send(res, 404, { error: 'no data' });
  }
  if (p.startsWith('/api/admin/')) {
    if (!isAdm()) return send(res, 401, { error: 'admin' });
    if (p === '/api/admin/info') { const now = Date.now(), SB = Object.values(db.subs || {}), subsN = { guest: SB.filter(x => x.apt === GUEST).length, apt: SB.filter(x => x.apt && x.apt !== GUEST && !x.owner).length, aptN: new Set(SB.filter(x => x.apt && x.apt !== GUEST && !x.owner).map(x => x.apt)).size, owner: SB.filter(x => x.owner).length }; return send(res, 200, { subsN, ownLog: (db.ownLog || []).slice(-12).reverse(), svc: db.svc || { every: 220, last: null }, ctar: ctar(), nogen: Object.keys(db.apts).filter(a => db.apts[a].nogen).sort(cmpA), mode: db.mode, lastIngest: db.lastIngest, dev: Object.fromEntries(Object.entries(db.dev).map(([k, v]) => [k, Math.round((now - v.ts) / 1000)])), apts: Object.keys(db.apts).length, months: Object.keys(db.months).sort(), pins: Object.keys(db.pins).length, group: db.sched.group, auto: db.auto || null, autoOn: AUTO_ON, tgImg: TG_IMG.map(c => ({ c, ...((db.tgImg || {})[c] || {}) })), yasno: YASNO.on ? { ...(db.yasno || {}), every: YASNO.every, fails: YASNO.fails } : null, schedLog: (db.schedLog || []).filter(x => !x.init).slice(-8).reverse(), sched: Object.keys(db.sched.days).sort(), demo: DEMO, ingestKey: !!INGEST_KEY, genMeter: genMeterOut(now), fuel: fuelOut(now), mqtt: mqttInfo() }); }
    if (p === '/api/admin/pdf' && M === 'POST') { const buf = await body(req, 15e6); try { return send(res, 200, parseMonth(await pdfText(buf))); } catch (e) { return send(res, 422, { error: e.message }); } }
    if (p === '/api/admin/month' && M === 'GET') { const m = db.months[u.searchParams.get('id') || '']; return m ? send(res, 200, m) : send(res, 404, { error: 'Місяць не знайдено' }); }
    if (p === '/api/admin/month' && M === 'POST') {
      const d = await json(req, 5e6);
      if (!/^\d{4}-\d{2}$/.test(d.id || '') || !Array.isArray(d.apts) || !d.apts.length || !d.apts.every(x => typeof x.a === 'string' && ['s', 'b', 'e', 'c', 'm', 'o', 't', 'r'].every(k => Number.isFinite(x[k])))) return send(res, 400, { error: 'Некоректні дані місяця' });
      applyMonth(d); return send(res, 200, { ok: true, id: d.id, apts: d.apts.length });
    }
    if (p === '/api/admin/mqtt-dev' && M === 'POST') {
      const b = await json(req, 1e4), id = String(b.id || '').trim(); if (!/^\d{4,14}$/.test(id)) return send(res, 400, { error: 'Номер пристрою: лише цифри (10 цифр)' });
      db.mqttDevs = db.mqttDevs || {};
      if (b.del) delete db.mqttDevs[id];
      else { const role = b.role === 'city' ? 'city' : 'apt', apt = String(b.apt || '').trim(); if (role === 'apt' && (!db.apts[apt] || apt === DEMO_ID)) return send(res, 400, { error: 'Такої квартири немає' }); db.mqttDevs[id] = { role, apt: role === 'apt' ? apt : '' }; }
      touch(); save(); return send(res, 200, { ok: true });
    }
    if (p === '/api/admin/monthly') {
      const cur = dstr(Date.now()).slice(0, 7), set = new Set(); for (const A of Object.values(db.apts)) for (const k of Object.keys(A.m || {})) if (k < cur) set.add(k);
      const months = [...set].sort().reverse(), mk = u.searchParams.get('m') || months[0] || prevMk(cur);
      const rows = Object.keys(db.apts).sort(cmpA).map(a => { const A = db.apts[a], r = monthsOf(A, cur, 999).find(x => x.mk === mk); return r ? { a, ...r } : { a, none: true }; });
      return send(res, 200, { months, mk, cur, rows });
    }
    if (p === '/api/admin/svc' && req.method === 'POST') { const b = await json(req), every = +b.every, last = b.last == null ? null : +b.last;
      if (!(every > 0 && every < 1e5) || (last != null && !(last >= 0 && last < 1e6))) return send(res, 400, { error: 'Перевірте значення' });
      db.svc = { every, last: last == null ? null : Math.round(last * 60) / 60, ts: Date.now() }; touch(); save(); return send(res, 200, { ok: true, svc: db.svc, genMeter: genMeterOut(Date.now()) }); }
    if (p === '/api/admin/ctar' && req.method === 'POST') { const b = await json(req), T = ctar(), day = +b.day, k = +b.k, from = +b.from, to = +b.to;
      if (!(day > 0 && day < 100) || !(k > 0 && k <= 1) || !(Number.isInteger(from) && from >= 0 && from < 24) || !(Number.isInteger(to) && to >= 0 && to < 24) || from === to) return send(res, 400, { error: 'Перевірте значення' });
      Object.assign(T, { day, k, from, to }); touch(); save(); return send(res, 200, { ok: true, ctar: T }); }
    if (p === '/api/admin/meter0' && req.method === 'POST') { const b = await json(req), A = db.apts[String(b.a || '').trim()]; if (!A) return send(res, 404, { error: 'Немає такої квартири' });
      for (const k of ['cityD', 'cityN', 'gen']) if (b[k] != null && !(Number.isFinite(+b[k]) && +b[k] >= 0 && +b[k] <= 1e7)) return send(res, 400, { error: 'Невірне число' });
      if (b.cityD != null) A.city0 = +(+b.cityD - (A.c || 0) + (A.cn || 0)).toFixed(3); if (b.cityN != null) A.cityN0 = +(+b.cityN - (A.cn || 0)).toFixed(3); if (b.gen != null) A.gen0 = +(+b.gen - (A.g || 0)).toFixed(3);
      (db.kwhLog = db.kwhLog || []).push({ ts: Date.now(), a: b.a, meter0: { cityD: A.city0 + A.c - (A.cn || 0), cityN: (A.cityN0 || 0) + (A.cn || 0), gen: A.gen0 + A.g } }); touch(); save(); return send(res, 200, { ok: true, cityD: A.city0 + A.c - (A.cn || 0), cityN: (A.cityN0 || 0) + (A.cn || 0), gen: A.gen0 + A.g }); }
    if (p === '/api/admin/kwh') { // перегляд і ручне коригування кВт квартири за день
      const b = M === 'POST' ? await json(req, 1e4) : Object.fromEntries(u.searchParams), A = db.apts[String(b.a || '')], dk = String(b.date || dstr(Date.now()));
      if (!A) return send(res, 400, { error: 'Такої квартири немає' });
      if (M === 'POST') { const v = +b.v, fr = b.from === 'g' ? 'g' : 'c', to = b.to === 'g' ? 'g' : b.to === 'c' ? 'c' : null; const D = A.d[dk];
        if (!D || !(v > 0) || v > D[fr] + 1e-6 || fr === to) return send(res, 400, { error: 'Неможливо: перевірте дату й кількість (не більше, ніж записано)' });
        const mv = (k, x) => { A[k] += x; D[k] += x; const M2 = A.m[dk.slice(0, 7)]; if (M2) M2[k] += x; };
        mv(fr, -v); if (to) mv(to, v);
        let r = v; const j = fr === 'g' ? 2 : 1; for (const H of (A.hh || []).filter(x => dstr(x[0]) === dk).sort((p2, q) => q[j] - p2[j])) { const w = Math.min(r, H[j]); H[j] = +(H[j] - w).toFixed(4); if (to) H[to === 'g' ? 2 : 1] = +(H[to === 'g' ? 2 : 1] + w).toFixed(4); r -= w; if (r <= 0) break; }
        if (A.sess && !to && dstr(A.sess.since) <= dk) { /* сесія — від загальної суми, скоротиться сама */ }
        (db.kwhLog = db.kwhLog || []).push({ ts: Date.now(), a: b.a, dk, fr, to, v }); touch(); save(); }
      const m0 = mid(new Date(dk + 'T12:00:00Z').getTime()), m1 = m0 + 864e5, hs = db.hist.filter(h => h.t >= m0 - 6e5 && h.t < m1), est = { c: 0, g: 0, n: 0 }; // оцінка за потужністю (зразки кожні 5 хв; увесь будинок)
      for (let i = 0; i < hs.length; i++) { const h = hs[i], nx = hs[i + 1], t0 = Math.max(h.t, m0), t1 = Math.min(nx ? nx.t : Math.min(Date.now(), h.t + HIST_STEP), h.t + 12 * 6e4, m1); if (t1 <= t0 || (h.m !== 'gen' && h.m !== 'city')) continue; est[h.m === 'gen' ? 'g' : 'c'] += h.p * (t1 - t0) / 36e5; est.n++; }
      est.c = +est.c.toFixed(2); est.g = +est.g.toFixed(2); est.sensors = Object.values(db.apts).filter(x => x.last).length;
      return send(res, 200, { est, a: b.a, date: dk, day: A.d[dk] || { c: 0, g: 0 }, city: A.city0 + A.c, gen: A.gen0 + A.g, meter: A.last ? A.last.t : null, log: (db.kwhLog || []).filter(x => x.a === b.a).slice(-5), glitch: (db.glitch || []).filter(x => x.a === b.a).slice(-5) });
    }
    if (p === '/api/admin/nogen' && M === 'POST') { const b = await json(req, 1e4), A = db.apts[String(b.a || '')]; if (!A) return send(res, 400, { error: 'Такої квартири немає' }); if (b.on) A.nogen = true; else delete A.nogen; touch(); save(); return send(res, 200, { ok: true }); }
    if (p === '/api/admin/mode' && M === 'POST') {
      const b = await json(req, 1e4), now = Date.now();
      if (b.m === 'auto') { if (db.forceMode) { db.forceMode = null; addFeed('Режим знову автоматичний', 'Ручний режим вимкнено, режим визначається за датчиками.'); } }
      else if (b.m === 'city' || b.m === 'gen') { const min = Math.max(5, Math.min(180, Math.round(+b.min || 60))); db.forceMode = { m: b.m, until: now + min * 6e4, ts: now }; addFeed('Режим встановлено вручну', (b.m === 'gen' ? 'Генератор' : 'Місто') + ' на ' + min + ' хв (аварійне перемикання).'); }
      else return send(res, 400, { error: 'Невідомий режим' });
      touch(); setMode(effMode(now), now); save();
      return send(res, 200, { ok: true, mode: db.mode, forced: forced(now) });
    }
    if (p === '/api/admin/mode') return send(res, 200, { mode: db.mode, auto: evalMode(Date.now()), forced: forced(Date.now()) });
    if (p === '/api/admin/refuel' && M === 'POST') {
      const d = await json(req, 1e4), now = Date.now();
      if (d.cfg) { const tank = Math.round(+d.cfg.tank * 10) / 10, warn = Math.round(+d.cfg.warn * 10) / 10; if (!(tank >= 1 && tank <= 100) || !(warn >= 0.5 && warn <= tank)) return send(res, 400, { error: 'Попередження має бути не більше, ніж запас бака' }); const apts = String(d.cfg.apts || '').split(/[,;\s]+/).map(x => x.trim()).filter(Boolean).slice(0, 60); db.refuelCfg = { tank, warn, apts }; if (db.refuel) { const f = fuelOut(now); db.refuel.w = f.run >= warn * 60 ? 1 : 0; db.refuel.c = f.run >= tank * 60 ? 1 : 0; } touch(); return send(res, 200, { ok: true, fuel: fuelOut(now) }); }
      if (d.clear) { delete db.refuel; touch(); return send(res, 200, { ok: true, fuel: fuelOut(now) }); }
      const used = Math.round((+d.used || 0) * 60); if (!(used >= 0 && used <= 100 * 60)) return send(res, 400, { error: 'Некоректні години' });
      db.refuel = { ts: now, base: used, w: 0, c: 0, motoMin: (genMeterOut(now) || {}).min }; addFeed('⛽ Генератор заправлено', 'Відлік до наступної заправки почато заново.'); touch(); return send(res, 200, { ok: true, fuel: fuelOut(now) });
    }
    if (p === '/api/admin/genmeter' && M === 'POST') {
      const d = await json(req, 1e4), v = Math.round(+d.v * 6e4) / 6e4; if (!Number.isFinite(v) || v < 0 || v > 1e6) return send(res, 400, { error: 'Некоректне значення' });
      db.genMeter = { v, ts: Date.now() }; touch(); return send(res, 200, { ok: true, genMeter: genMeterOut(Date.now()) });
    }
    if (p === '/api/admin/autosched' && M === 'POST') { const r = await autoSched(); if (YASNO.on) await yasnoSched(); return send(res, 200, r); }
    if (p === '/api/admin/schedule' && M === 'POST') {
      const b = await json(req), r = parseSchedule(String(b.text || ''), Date.now()); if (!Object.keys(r.days).length) return send(res, 422, { error: 'Не знайдено «Сьогодні, дд.мм» або «Завтра, дд.мм» з інтервалами' });
      Object.assign(db.sched.days, r.days); db.sched.pub = db.sched.pub || {}; for (const k of Object.keys(r.days)) db.sched.pub[k] = Date.now(); if (r.group) db.sched.group = r.group; touch(); save(); return send(res, 200, { ok: true, days: r.days, group: db.sched.group });
    }
    if (p === '/api/admin/summary') {
      const ids = Object.keys(db.months).sort(), id = ids[ids.length - 1]; if (!id) return send(res, 200, { none: true });
      const d = db.months[id], full = ids.filter(k => !db.months[k].bal).pop(), fd = full && db.months[full], list = [];
      let debt = 0, sum = 0;
      for (const x of d.apts) { if (x.f === 'off') continue; const bal = d.bal ? x.b : x.r, fx = fd && fd.apts.find(z => z.a === x.a), chg = fx ? fx.t : 0, st = bal < 0 ? 'debt' : (chg > 0 && bal < chg * 0.5) ? 'low' : 'ok'; if (bal < 0) debt += bal; sum += bal; list.push({ a: x.a, bal: Math.round(bal), chg: Math.round(chg), st }); }
      list.sort((p1, q) => p1.bal - q.bal);
      return send(res, 200, { title: d.title, bal: !!d.bal, list, debt: Math.round(debt), sum: Math.round(sum), nDebt: list.filter(x => x.st === 'debt').length, nLow: list.filter(x => x.st === 'low').length, pins: Object.keys(db.pins).length, apts: Object.keys(db.apts).length });
    }
    if (p === '/api/admin/logins') return send(res, 200, { list: db.logins.slice(-100).reverse() });
    if (p === '/api/admin/backup') { const name = 'svitlo-backup-' + dstr(Date.now()) + '.json'; res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'content-disposition': 'attachment; filename="' + name + '"', 'cache-control': 'no-store' }); return res.end(JSON.stringify(db)); }
    if (p === '/api/admin/restore' && M === 'POST') {
      const n = await json(req, 60e6);
      if (!n || typeof n.apts !== 'object' || typeof n.months !== 'object' || typeof n.pins !== 'object' || !Array.isArray(n.periods)) return send(res, 400, { error: 'Це не схоже на резервну копію Світла' });
      try { fs.copyFileSync(DBF, DBF + '.bak'); } catch (_) {}
      for (const k of Object.keys(db)) delete db[k]; Object.assign(db, { dev: {}, events: [], hist: [], histH: [], vlog: [], logins: [], sched: { group: '15.1', days: {} }, mode: 'unknown', modeSince: Date.now(), lastIngest: 0 }, n);
      touch(); save(); return send(res, 200, { ok: true, apts: Object.keys(db.apts).length, months: Object.keys(db.months).length });
    }
    if (p === '/api/admin/apt' && M === 'POST') {
      const b = await json(req), a = String(b.a || '').trim(); if (!/^\d{1,3}\/\d{1,3}$/.test(a)) return send(res, 400, { error: 'Номер у форматі 8/12' });
      const ids = Object.keys(db.months).sort(), last = db.months[ids[ids.length - 1]];
      if (b.del) {
        if (!db.apts[a]) return send(res, 404, { error: 'Такої квартири немає' });
        delete db.apts[a]; delete db.pins[a]; if (last) { last.apts = last.apts.filter(x => x.a !== a); last.apts.forEach((x, i) => { x.n = i + 1; }); }
        touch(); save(); return send(res, 200, { ok: true, removed: a });
      }
      if (db.apts[a]) return send(res, 409, { error: 'Така квартира вже є' });
      db.apts[a] = { city0: 0, gen0: 0, c: 0, g: 0, d: {}, m: {} };
      if (last && !last.apts.some(x => x.a === a)) { last.apts.push({ n: last.apts.length + 1, a, f: '', s: 0, b: 0, e: 0, c: 0, m: 0, o: 0, t: 0, r: 0 }); last.apts.sort((p1, q) => cmpA(p1.a, q.a)); last.apts.forEach((x, i) => { x.n = i + 1; }); }
      touch(); save(); return send(res, 200, { ok: true, added: a });
    }
    if (p === '/api/admin/push' && M === 'POST') {
      const b = await json(req), t0 = String(b.title || '').trim().slice(0, 80) || 'Світло Комфорт', t = /^\p{Extended_Pictographic}/u.test(t0) ? t0 : '📢 ' + t0, m = String(b.body || '').trim().slice(0, 300); if (!m) return send(res, 400, { error: 'Порожнє повідомлення' });
      addFeed(t, m);
      const only = Array.isArray(b.apts) && b.apts.length ? new Set(b.apts.map(String)) : null; const n = await pushEach('msg', s => (only && !only.has(s.apt) ? null : { title: t, body: m, tag: 'msg' })); return send(res, 200, { ok: true, sent: n, subs: Object.keys(db.subs).length });
    }
    if (p === '/api/admin/owner' && M === 'POST') {
      const b = await json(req), s = b.sub || {}, k = s.keys || {};
      if (!/^https:\/\//.test(s.endpoint || '')) return send(res, 400, { error: 'bad sub' });
      if (b.on === false) { if (db.subs[s.endpoint]) db.subs[s.endpoint].owner = false; }
      else { if (!k.p256dh || !k.auth) return send(res, 400, { error: 'bad sub' }); const o = db.subs[s.endpoint] || {}; db.subs[s.endpoint] = { ...o, ep: s.endpoint, p256dh: k.p256dh, auth: k.auth, apt: o.apt || '', ts: Date.now(), owner: true }; }
      touch(); save(); return send(res, 200, { ok: true, owners: Object.values(db.subs).filter(x => x.owner).length });
    }
    if (p === '/api/admin/owner-test' && M === 'POST') { const r = await pushTo(s => s.owner, { k: 'own', title: 'Світло Комфорт · власнику', body: 'Службові сповіщення працюють ✅', tag: 'own' }); return send(res, 200, { ok: true, sent: r.length, r }); }
    if (p === '/api/admin/pins' && M === 'POST') {
      const b = await json(req), out = {};
      if (b.show) { const all = {}; for (const a of Object.keys(db.apts).sort(cmpA)) if (a !== DEMO_ID) all[a] = db.pins[a] ? pinDec(db.pins[a]) : undefined; return send(res, 200, { all }); }
      for (const a of Object.keys(db.apts).sort(cmpA)) if (b.only ? a === b.only : (b.reset || !db.pins[a])) { const pin = String(crypto.randomInt(100000, 1000000)), salt = crypto.randomBytes(8).toString('hex'); db.pins[a] = { salt, hash: pinHash(pin, salt), enc: pinEnc(pin) }; out[a] = pin; }
      touch(); save(); return send(res, 200, { pins: out });
    }
  }
  if (M === 'GET' && !p.startsWith('/api/')) return serve(res, p);
  send(res, 404, { error: 'not found' });
}
// ---------- MQTT-приймач (датчики smart-MAIC) ----------
const mqttSeen = {}; let mqtt = null;
const dense = a => { const r = a ? Array.from(a) : []; return r.length && r.every(Number.isFinite) ? r : []; };
const mqttCache = {};
function mqttFrame(id, P, ip, now) { // кадр датчика (усі топіки одного циклу) → звичайний /api/ingest
  mqttSeen[id] = { ts: now, ip, keys: Object.keys(P) };
  // кадр може прийти неповним (частина фаз у наступному кадрі, особливо після перепідключення) → тримаємо останні значення кожної фази
  const d = (db.mqttDevs || {})[id]; if (!d) return;
  const C = mqttCache[id] = mqttCache[id] || {}, merge = (k, fresh) => { const o = C[k] = C[k] || {}; for (const [i, v] of Object.entries(P[k] || {})) if (Number.isFinite(+v)) o[i] = { v: +v, t: now }; return Object.keys(o).sort().map(i => o[i]).filter(x => !fresh || now - x.t < fresh).map(x => x.v); };
  const W = merge('W', 15000), V = merge('V', 15000), A = merge('A', 15000), PF = merge('PF', 15000).map(x => x > 1.5 ? x / 100 : x), sum = a => a.reduce((q, x) => q + x, 0); // smart-MAIC шле PF у відсотках (85 = 0,85)
  const nph = C.nph = Math.max(C.nph || 0, d && d.role === 'apt' ? 3 : 1, Object.keys(P.W || P.V || {}).length, Object.keys(P.Wh || {}).length); // D103 — завжди 3 фази
  const wh = merge('Wh'), kw = merge('KWh'), kwh = wh.length && wh.length >= nph ? sum(wh) / 1000 : kw.length && kw.length >= nph && !wh.length ? sum(kw) : undefined; // лічильник — лише коли відомі всі фази
  const it = { power_kw: sum(W) / 1000, voltage: V, current: A, ts: now };
  if (kwh !== undefined) it.total_kwh = kwh;
  if (d.role === 'city') ingest({ ...it, device: 'city' }, now);
  else if (d.role === 'apt' && db.apts[d.apt]) ingest({ ...it, device: 'apt:' + d.apt, phase_kw: W.map(x => x / 1000), pf: PF.length ? sum(PF) / PF.length : undefined }, now);
}
if (E.MQTT_PORT && E.MQTT_PASS && +E.MQTT_PORT !== PORT) mqtt = require('./mqtt').start({ port: +E.MQTT_PORT, user: E.MQTT_USER || 'svitlo', pass: E.MQTT_PASS, onFrame: mqttFrame, log: console.log });
const mqttInfo = () => ({ on: !!mqtt, port: E.MQTT_PORT ? +E.MQTT_PORT : null, user: E.MQTT_USER || 'svitlo', stats: mqtt ? mqtt.stats : null,
  devs: Object.entries(db.mqttDevs || {}).map(([id, d]) => ({ id, role: d.role, apt: d.apt || '', ts: (mqttSeen[id] || {}).ts || 0 })),
  fix: db.fixSplit1 || null, seen: Object.entries(mqttSeen).filter(([id]) => !(db.mqttDevs || {})[id]).map(([id, x]) => ({ id, ts: x.ts, ip: x.ip, keys: x.keys })), tail: mqtt ? mqtt.tail.slice(-20).reverse() : [], lastBy: mqtt ? Object.entries(mqtt.lastBy).map(([id, x]) => ({ id, ...x })) : [] });
const server = http.createServer((req, res) => { handle(req, res).catch(e => { if (!res.headersSent) send(res, e.status || 500, { error: e.message || 'error' }); else res.end(); }); });


// ---------- автозавантаження графіка з публічного Telegram-каналу ----------
const AUTO_ON = E.AUTO_SCHED !== '0', TG_IMG = (E.TG_IMG_CHANNELS != null ? E.TG_IMG_CHANNELS : 'avariykaaa,truexadnepr,dniproavariyka').split(',').map(x => x.trim()).filter(x => /^\w{4,40}$/.test(x));
// ---------- джерела графіка: Telegram-канал і API «Ясно» (хто перший — той і застосовує) ----------
const schedSeen = { tg: false, yasno: false }, SRC_NAME = { tg: 'Telegram', yasno: 'Ясно' };
const segsText = sg => sg && sg.length ? sg.map(q => hhmm(q[0]) + '–' + hhmm(q[1])).join(' ') : 'без відключень';
function schedObserve(src, date, segs, ts) { // журнал: хто з джерел першим приніс цю версію графіка і з якою затримкою другий
  db.schedLog = db.schedLog || []; const sig = JSON.stringify(segs); let e = db.schedLog.find(x => x.date === date && x.sig === sig);
  if (!e) { e = { date, sig, txt: segsText(segs), first: { src, ts }, second: null, init: !((schedSeen.tg || !TG_IMG.length) && schedSeen.yasno) }; db.schedLog.push(e); if (db.schedLog.length > 40) db.schedLog.shift(); touch(); }
  else if (!e.second && e.first.src !== src) { e.second = { src, ts }; touch(); }
}
// канали часто публікують лише «що лишилося на сьогодні» (минулі відключення зникають зі списку) — це не зміна графіка:
// для сьогодні залишаємо минулу частину попереднього графіка, а від нового беремо лише те, що ще попереду
function keepPast(prev, nw, h) {
  const out = []; for (const z of prev) if (z[0] < h) out.push([z[0], Math.min(z[1], h)]); for (const z of nw) if (z[1] > h) out.push([z[0], z[1]]); // відключення, що вже триває, зберігає свій справжній початок
  out.sort((a, b) => a[0] - b[0]); const r = []; for (const z of out) { const l = r[r.length - 1]; if (l && z[0] <= l[1] + 1e-6) l[1] = Math.max(l[1], z[1]); else r.push([z[0], z[1]]); } return r;
}
const mergeToday = (date, prev, segs, now) => (prev && date === dstr(now) && db.sched.pub && db.sched.pub[date]) ? keepPast(prev, segs, hnow(now)) : segs;
function applySched(src, date, segs, now, pub, full) { // full: джерело дає весь день, а не лише решту — застосувати графік дня з джерела; повертає true, якщо щось змінилося
  const prev = db.sched.days[date]; if (!full) segs = mergeToday(date, prev, segs, now); if (prev && JSON.stringify(prev) === JSON.stringify(segs)) return false;
  db.sched.days[date] = segs; (db.sched.pub = db.sched.pub || {})[date] = pub || now; touch(); notifySched([date], now, { [date]: prev }); return true;
}
const YASNO = { region: E.YASNO_REGION || '3', dso: E.YASNO_DSO || '301', on: E.YASNO_SCHED !== '0', every: Math.max(20, +E.YASNO_POLL_SEC || 60), fails: 0, next: 0 };
// екстрені відключення: лише коли «Ясно» прямо передає цей статус для нашої черги; без підтвердження понад годину — знімаємо позначку
function emergOn(date, now) { const e = db.yasno && db.yasno.em && db.yasno.em[date]; return !!e && now - e.ts < 36e5; }
function emergNotify(now, st) {
  const Y = db.yasno, on = st === 'EmergencyShutdowns', td = dstr(now);
  if (Y.emN === undefined) { Y.emN = on; return; } // перший запуск: запам'ятовуємо стан без сповіщення
  if (on) { Y.emOff = 0; if (Y.emN) return; Y.emN = true; const t = '🚨 Введено екстрені відключення', b = 'Черга ' + db.sched.group + ' • графік зараз не діє, світло можуть вимикати будь-коли';
    addFeed(t, b); pushTo(() => true, { k: 'sched', title: t, body: b, tag: 'emerg' }).catch(() => {}); return; }
  if (!Y.emN || (Y.emOff = (Y.emOff || 0) + 1) < 2) return; // скасування — після двох відповідей поспіль
  Y.emN = false; Y.emOff = 0; const sg = db.sched.days[td], t = '✅ Екстрені відключення скасовано', b = st === 'ScheduleApplies' && sg ? 'Знову діє графік на сьогодні: ' + fmtSegs(sg) : 'Черга ' + db.sched.group + ' • новий графік з’явиться, щойно його опублікують';
  addFeed(t, b); pushTo(() => true, { k: 'sched', title: t, body: b, tag: 'emerg' }).catch(() => {});
}
async function yasnoSched() {
  const now = Date.now(); db.yasno = db.yasno || { upd: {} };
  try {
    const r = await fetch(`https://app.yasno.ua/api/blackout-service/public/shutdowns/regions/${YASNO.region}/dsos/${YASNO.dso}/planned-outages`, { headers: { 'user-agent': 'SvitloKomfort/1.0 (+https://gencomfort.up.railway.app)', accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('Ясно: HTTP ' + r.status);
    const j = await r.json(), g = j[db.sched.group]; if (!g) throw new Error('Ясно: немає групи ' + db.sched.group);
    const upd = Date.parse(g.updatedOn) || 0, changed = [], EM = db.yasno.em = db.yasno.em || {};
    for (const day of [g.today, g.tomorrow]) {
      if (!day || !day.date) continue; const date = day.date.slice(0, 10), st = day.status;
      if (st === 'EmergencyShutdowns') { EM[date] = { ts: now, since: (EM[date] || {}).since || now }; continue; }
      if (st) delete EM[date];
      if (st !== 'ScheduleApplies' || !Array.isArray(day.slots) || !day.slots.length) continue;
      const segs = []; for (const s of day.slots) if (s.type === 'Definite') { const a = s.start / 60, b = s.end / 60, l = segs[segs.length - 1]; if (l && Math.abs(l[1] - a) < 1e-6) l[1] = b; else segs.push([a, b]); }
      schedObserve('yasno', date, segs, now);
      const had = !!db.sched.days[date], fresh = date in db.yasno.upd && db.yasno.upd[date] !== upd; db.yasno.upd[date] = upd;
      // застосовуємо лише нову публікацію самого «Ясно» (updatedOn змінився) або день без даних; застарілу відповідь не накладаємо на новіший пост каналу
      if (fresh || !had) if (applySched('yasno', date, segs, now, upd || now, true)) changed.push(date);
    }
    if (g.today && g.today.date && g.today.date.slice(0, 10) === dstr(now) && g.today.status) emergNotify(now, g.today.status);
    for (const k of Object.keys(EM)) if (k < dstr(now)) delete EM[k];
    { const sm = [g.today, g.tomorrow].map(d => d ? (d.date || '').slice(0, 10) + ' ' + d.status + ' ' + (d.slots || []).filter(x => x.type === 'Definite').map(x => hhmm(x.start / 60) + '–' + hhmm(x.end / 60)).join(' ') : '—').join(' | ') + ' | ' + g.updatedOn; if (sm !== YASNO.sm) { YASNO.sm = sm; console.log('YASNO ' + sm); } }
    db.yasno.seen = true; db.yasno.ts = now; db.yasno.ok = true; db.yasno.msg = changed.length ? 'Оновлено: ' + changed.join(', ') : 'Нових змін немає'; db.yasno.updatedOn = g.updatedOn; YASNO.fails = 0;
  } catch (e) { YASNO.fails++; db.yasno.ts = now; db.yasno.ok = false; db.yasno.msg = e.message || String(e); }
  schedSeen.yasno = true; touch();
}
async function yasnoLoop() { // раз на YASNO_POLL_SEC; після помилок інтервал росте (1 → 2 → 5 → 15 хв) і повертається після успіху
  await yasnoSched(); const mul = [1, 2, 5, 15][Math.min(YASNO.fails, 3)]; setTimeout(yasnoLoop, YASNO.every * 1000 * mul);
}
const OCR = require('./ocr'), TXT = require('./tgtext');
function tgPhotos(html) { // публічна сторінка t.me/s/<канал> → [{ id, ts, photos }]; текст показуємо жильцям ніколи: беремо з нього лише години
  const out = [];
  for (const blk of html.split('tgme_widget_message_wrap').slice(1)) {
    const id = +(blk.match(/data-post="[^"\/]+\/(\d+)"/) || [])[1]; if (!id) continue; const tm = [...blk.matchAll(/<time[^>]*datetime="([^"]+)"/g)].pop();
    const photos = [...blk.matchAll(/class="[^"]*tgme_widget_message_photo_wrap[^>]*?background-image:\s*url\((?:'|&#39;|&quot;)?(https:\/\/[^'")&]+)/g)].map(m => m[1]).filter(u => { try { return /(^|\.)(telesco\.pe|telegram-cdn\.org)$/.test(new URL(u).hostname); } catch (e) { return false; } });
    const tx = [...blk.matchAll(/class="tgme_widget_message_text(?![^"]*reply)[^"]*"[^>]*>([\s\S]*?)<\/div>/g)].map(m => TXT.clean(m[1])).join('\n').slice(0, 4000);
    out.push({ id, text: tx, ts: tm ? Date.parse(tm[1]) || 0 : 0, photos }); }
  return out.sort((a, b) => a.id - b.id); }
function tgApply(date, segs, ts, now, full) { // повертає: applied | same | old
  const cur = db.sched.days[date], sig = JSON.stringify(segs), seen = (db.schedLog || []).some(x => x.date === date && x.sig === sig), pub = ((db.sched.pub || {})[date]) || 0;
  schedObserve('tg', date, segs, ts);
  if (cur && JSON.stringify(cur) === sig) return 'same';
  if (cur && (seen || ts <= pub)) return 'old'; // повтор попередньої версії або пост старіший за чинний графік
  return applySched('tg', date, segs, now, ts, full) ? 'applied' : 'same'; }
// обіцяний час: лише поки світла немає, якщо пост вийшов після вимкнення, і не довше години після обіцяного
function promNow(now, mode, since) { const P = db.prom; return P && (mode === 'gen' || mode === 'off') && P.pts > since && now < P.at + 36e5 ? { kind: P.kind, t: hhmm(P.h) } : null; }
const tgDiag = {};
async function tgChannel(ch, now) {
  const R = db.tgImg[ch] = db.tgImg[ch] || { last: 0 }, group = parseInt(db.sched.group, 10);
  try {
    const r = await fetch('https://t.me/s/' + ch, { headers: { 'user-agent': 'Mozilla/5.0 svitlo' }, signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('t.me: HTTP ' + r.status);
    const posts = tgPhotos(await r.text()); if (!posts.length) throw new Error('постів не знайдено');
    R.posts = posts.length; let k = 0; if (!tgDiag[ch]) { tgDiag[ch] = 1; console.log('TGCH ' + ch + ' останній оброблений ' + R.last + '; пости: ' + posts.map(p => p.id + ':' + p.photos.length).join(' ')); if (!R.last) posts.filter(p => /груп|черг/i.test(p.text) && /\d:\d\d/.test(p.text)).slice(-6).forEach(p => console.log('TGSEE ' + ch + '/' + p.id + ' ' + JSON.stringify(p.text.slice(0, 900)))); }
    R.tx = R.tx || {}; for (const id of Object.keys(R.tx)) if (+id < posts[0].id) delete R.tx[id];
    for (const p of posts) { const cd = [-1, 0, 1].map(x => dstr(p.ts + x * 864e5)), sg = p.text ? TXT.sched(p.text, db.sched.group) : null, dt = sg && OCR.textDate(p.text, cd), pr = p.text ? TXT.promise(p.text, db.sched.group) : null, key = JSON.stringify([sg && dt ? dt : 0, sg, pr]), edited = p.id <= R.last && R.tx[p.id] !== undefined && R.tx[p.id] !== key;
      const ets = edited ? now : p.ts; R.tx[p.id] = key; if (p.id <= R.last && !edited) continue; // відредагований пост читаємо ще раз
      if (p.ts && now - p.ts < 36 * 36e5 && p.text) {
        if (sg && dt && dt >= dstr(now)) { R.read = { ts: now, post: p.id, pts: ets, date: dt, txt: segsText(sg), res: tgApply(dt, sg, Math.min(ets, now), now), size: 'текст' }; console.log('TGTXT ' + ch + '/' + p.id + ' ' + JSON.stringify(R.read)); }
        if (pr) { let at = mid(p.ts) + pr.h * 36e5; if (at < ets - 30 * 6e4) at += 864e5; if (at - ets < 20 * 36e5) { console.log('TGPROM ' + ch + '/' + p.id + ' ' + pr.kind + ' ' + hhmm(pr.h)); if (!db.prom || ets >= db.prom.pts) db.prom = { ch, post: p.id, pts: ets, kind: pr.kind, h: pr.h, at }; } } }
      if (p.ts && now - p.ts < 36 * 36e5 && !edited) for (const u of p.photos) { if (++k > 12) break;
        const q = await fetch(u, { signal: AbortSignal.timeout(20000) }); if (!q.ok) throw new Error('фото: HTTP ' + q.status); if (+(q.headers.get('content-length') || 0) > 6e6) continue;
        const b = Buffer.from(await q.arrayBuffer()), sz = OCR.jpegSize(b); if (b.length > 6e6 || !OCR.looksLike(sz)) { console.log('TGSKIP ' + ch + '/' + p.id + ' ' + (sz ? sz.w + 'x' + sz.h : 'не JPEG ' + b.subarray(0, 4).toString('hex')) + ' ' + b.length); continue; }
        try { const g = await OCR.read(b, group, [-1, 0, 1].map(x => dstr((p.ts || now) + x * 864e5)), p.text, +(String(db.sched.group).split('.')[1] || 1));
          { const c0 = db.sched.days[g.date], ov = l => { let t = 0; for (const a of l) for (const b of c0) t += 2 * Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0])); for (const a of l.concat(c0)) t -= a[1] - a[0]; return t; }; if (g.other && c0 && c0.length && ov(g.other) > ov(g.segs)) throw new Error('не ясно, яка з підгруп наша'); } let res = 'day';
          if (g.date === dstr(now) || g.date === dstr(now + 864e5)) res = tgApply(g.date, g.segs, Math.min(p.ts, now), now, true);
          R.read = { ts: now, post: p.id, pts: p.ts, date: g.date, txt: segsText(g.segs), res, size: sz.w + 'x' + sz.h }; delete R.bad;
        } catch (e) { if (e.tool) throw e; R.bad = { ts: now, post: p.id, msg: String(e.message).slice(0, 120), size: sz.w + 'x' + sz.h }; }
        console.log('TGIMG ' + ch + '/' + p.id + ' ' + JSON.stringify(R.bad || R.read) + (R.bad ? ' | ' + p.text.slice(0, 160).replace(/\s+/g, ' ') : '')); }
      R.last = Math.max(R.last, p.id); }
    R.ts = now; R.ok = true; delete R.err;
  } catch (e) { console.log('TGERR ' + ch + ' ' + (e.message || e)); R.ts = now; R.ok = false; R.err = String(e.message || e).slice(0, 120); }
  touch(); }
if (db.tgRe1 !== 7) { db.tgRe1 = 7; for (const x of Object.values(db.tgImg || {})) x.last = 0; dirty = true; } // перечитати канал один раз
let tgBusy = false;
async function autoSched() { // картинки з графіком у публічних Telegram-каналах
  db.tgImg = db.tgImg || {}; if (tgBusy) return db.tgImg; tgBusy = true;
  try { for (const ch of TG_IMG) await tgChannel(ch, Date.now()); schedSeen.tg = true; save(); } finally { tgBusy = false; } return db.tgImg; }

// ---------- демо-квартира 0/0: симуляція, ніде не враховується ----------
const DEMO_ID = '0/0', DEMO_ON = E.DEMO_APT !== '0', DEMO2 = '0/1'; // 0/1 — демо квартири без генератора
const GUEST = 'info'; // режим перегляду без квартири: лише світло, графік, сповіщення
function isNoGen(a) { return a === GUEST || (DEMO_ON && a === DEMO2) || !!(a && db.apts[a] && db.apts[a].nogen); }
function dPow(ts) { const h = hnow(ts), b = 0.32 + 1.1 * Math.exp(-((h - 8) ** 2) / 3) + 2.4 * Math.exp(-((h - 19.5) ** 2) / 4) + 0.6 * Math.exp(-((h - 13) ** 2) / 5);
  return Math.max(0.12, +(0.6 * b * (1 + 0.18 * Math.sin(ts / 37e3) + 0.1 * Math.sin(ts / 9e3 + 1) + 0.06 * Math.sin(ts / 2.3e3))).toFixed(3)); }
function segMode(ts) { const sg = db.sched.days[dstr(ts)], h = hnow(ts); return sg && sg.some(q => q[0] <= h && h < q[1]) ? 'gen' : 'city'; }
function demoIntegrate(A, from, to, now) {
  for (let t = from; t < to; t += 30000) { const s = Math.min(30000, to - t), m = t + s / 2, p = dPow(m), e = p * s / 3.6e6, k = (now - m < 60000 && (db.mode === 'gen' || db.mode === 'city') ? db.mode : segMode(m)) === 'gen' ? 'g' : 'c', dk = dstr(m), mk = dk.slice(0, 7);
    A[k] += e; (A.d[dk] = A.d[dk] || { c: 0, g: 0 })[k] += e; (A.m[mk] = A.m[mk] || { c: 0, g: 0 })[k] += e; A.last.t += e;
    if (A.pkd !== dk) { A.pkd = dk; A.pkv = 0; } A.pkv = Math.max(A.pkv || 0, p); A.last.p = p; }
  A.last.ts = to;
}
function demoSeed(now) {
  const A = { city0: 5230, gen0: 4100, c: 0, g: 0, d: {}, m: {}, last: { ts: now, t: 6330, p: 0 } };
  for (let i = 45; i >= 1; i--) { const k = dstr(now - i * 864e5), tot = 11 + 3 * (0.5 + 0.5 * Math.sin(i * 1.7)), g = tot * (0.18 + 0.12 * (0.5 + 0.5 * Math.sin(i * 2.9 + 1))), mk = k.slice(0, 7);
    A.d[k] = { c: tot - g, g }; (A.m[mk] = A.m[mk] || { c: 0, g: 0 }); A.m[mk].c += tot - g; A.m[mk].g += g; A.c += tot - g; A.g += g; A.last.t += tot; }
  db.demoApt = A; A.last.ts = mid(now); demoIntegrate(A, mid(now), now, now); touch();
}
function demoStep() {
  if (!DEMO_ON) return; const now = Date.now(); if (!db.demoApt) return demoSeed(now);
  const A = db.demoApt; demoIntegrate(A, Math.max(A.last.ts, now - 2 * 864e5), now, now);
}
function demoRowFor(d) {
  if (d.bal) return { n: 0, a: DEMO_ID, f: '', s: 0, b: 9000, e: 0, c: 0, m: 0, o: 0, t: 0, r: 9000 };
  const c = 300 + [...String(d.id || d.title || '')].reduce((q, ch) => (q * 31 + ch.charCodeAt(0)) % 997, 7) % 260, m = Math.round(c * d.final + (d.idleApt || 0)), o = d.otherApt || 0, t = m + o;
  return { n: 0, a: DEMO_ID, f: '', s: 0, b: 20000, e: c, c, m, o, t, r: 20000 - t };
}
function demoInit() {
  if (!DEMO_ON) return;
  if (!db.pins[DEMO2]) { const salt = crypto.randomBytes(8).toString('hex'); db.pins[DEMO2] = { salt, hash: pinHash(E.DEMO_PIN || '0000', salt) }; touch(); }
  if (!db.pins[DEMO_ID]) { const salt = crypto.randomBytes(8).toString('hex'); db.pins[DEMO_ID] = { salt, hash: pinHash(E.DEMO_PIN || '0000', salt) }; touch(); }
  demoStep(); setInterval(demoStep, 5000);
}

// ---------- фонові задачі ----------
function tick() {
  const now = Date.now(); setMode(effMode(now), now); pushSoon(now); pushBalance(now); pushOwner(now); pushFuel(now);
  { const src0 = db.mode === 'gen' ? db.dev.generator : db.mode === 'city' ? db.dev.city : null, ag = (db.mode === 'gen' || db.mode === 'city') ? aggHouse(now) : null, src = ag ? { ts: now, p: ag.p } : (src0 && now - src0.ts < STALE ? src0 : null), last = db.hist[db.hist.length - 1];
    if (src && now - src.ts < STALE && (!last || now - last.t >= HIST_STEP)) { db.hist.push({ t: now, p: +(src.p || 0).toFixed(2), m: db.mode }); { const hb = Math.floor(now / 36e5) * 36e5, L = db.histH[db.histH.length - 1], pv = +(src.p || 0); if (L && L.t === hb) { L.p = +((L.p * L.n + pv) / (L.n + 1)).toFixed(2); L.n++; } else db.histH.push({ t: hb, p: pv, n: 1 }); if (db.histH.length > 840) db.histH.shift(); if (db.mode === 'gen') { const L2 = db.histG[db.histG.length - 1]; if (L2 && L2.t === hb) { L2.p = +((L2.p * L2.n + pv) / (L2.n + 1)).toFixed(2); L2.n++; } else db.histG.push({ t: hb, p: pv, n: 1 }); if (db.histG.length > 840) db.histG.shift(); } } if (db.hist.length > 4400) db.hist.splice(0, db.hist.length - 4400); touch(); } }
  const cut = dstr(now - 62 * 864e5); for (const a of Object.values(db.apts)) for (const k of Object.keys(a.d)) if (k < cut) { delete a.d[k]; touch(); }
  const old = dstr(now - 3 * 864e5); for (const k of Object.keys(db.sched.days)) if (k < old) { delete db.sched.days[k]; touch(); }
  save();
}
setInterval(tick, 30000);
setInterval(() => { const now = Date.now(); setMode(effMode(now), now); }, 2000); // швидка перевірка режиму (мовчання D101)
if (AUTO_ON && TG_IMG.length) { setTimeout(autoSched, 20000); setInterval(autoSched, Math.max(60, +E.TG_POLL_SEC || 120) * 1000); } if (YASNO.on && AUTO_ON) setTimeout(yasnoLoop, 8000); process.on('SIGTERM', () => { save(); process.exit(0); });

// ---------- DEMO: тестові дані та імітація датчиків ----------
function demo() {
  const f = path.join(__dirname, 'sample', 'nov2026.json'); if (!fs.existsSync(f)) return;
  const d = JSON.parse(fs.readFileSync(f, 'utf8')); if (!db.months[d.id]) applyMonth(d);
  let lastTot = 60;
  const step = () => {
    const now = Date.now(), h = hnow(now), td = dstr(now), tm = dstr(now + 864e5);
    db.sched.days[td] = db.sched.days[td] || [[0, 1.5], [3, 7.5], [9, 13.5], [15, 19.5], [21, 24]];
    if (!db.sched.days[tm] && h >= 21) db.sched.days[tm] = [[0, 1.5], [4, 10.5], [13, 19.5], [22, 24]];
    const out = db.sched.days[td].some(([s, e]) => h >= s && h < e);
    ingest({ device: 'city', power_kw: out ? 0 : lastTot, voltage: out ? [0, 0, 0] : [229, 231, 228] }, now);
    ingest({ device: 'generator', power_kw: out ? lastTot : 0, voltage: out ? [226, 228, 227] : [0, 0, 0] }, now);
    let tot = 0;
    for (const x of d.apts) { if (x.f === 'off') continue; const A = db.apts[x.a], p = Math.round(x.c / 319 * (0.5 + Math.random()) * 100) / 100; tot += p; ingest({ device: 'apt:' + x.a, power_kw: p, total_kwh: ((A && A.last && A.last.t) || x.e) + p * 20 / 3600 }, now); }
    lastTot = tot;
  };
  step(); setInterval(step, 20000);
}
if (DEMO) demo();
demoInit();
server.listen(PORT, () => console.log(`Світло запущено на порту ${PORT}${DEMO ? ' (DEMO)' : ''}; дані: ${DATA}`));
