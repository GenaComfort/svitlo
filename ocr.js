'use strict';
// Читання картинки «Графік відключень · Дніпропетровська область» (оформлення Energy-UA): клітинка групи → інтервали без світла.
// Приймаємо лише те, що пройшло всі перевірки: формат, номер групи, дата, порядок інтервалів і сума годин «−N» у клітинці.
const { execFile } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const run = (c, a) => new Promise((ok, no) => execFile(c, a, { timeout: 30000, maxBuffer: 1 << 20 }, (e, so) => (e ? no(Object.assign(new Error(c + ': ' + (e.code === 'ENOENT' ? 'не встановлено' : 'помилка')), { tool: e.code === 'ENOENT' })) : ok(so))));
const BW = 1328; // розмітка еталонної картинки
exports.jpegSize = b => { // ширина/висота з заголовка JPEG
  if (!b || b.length < 4 || b[0] !== 0xFF || b[1] !== 0xD8) return null;
  for (let i = 2; i + 9 < b.length;) { if (b[i] !== 0xFF) return null; const m = b[i + 1]; if (m === 0xFF) { i++; continue; } if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) }; i += 2 + b.readUInt16BE(i + 2); }
  return null; };
exports.looksLike = s => !!s && s.w >= 380 && s.h >= 740 && s.h <= 4000 && s.w / s.h > 0.47 && s.w / s.h < 0.66;
// cands — можливі дати 'РРРР-ММ-ДД' (навколо дня поста); шрифт дати дрібний, «1» і «7» можуть плутатися, тож порівнюємо їх як одне
const pickDate = (t, cands) => { const m = /(\d{2})\.?(\d{2})\.?(20\d{2})/.exec(t.replace(/\s/g, '')); if (!m) return null; const n = x => x.replace(/7/g, '1'), hit = cands.filter(c => n(c.slice(8) + c.slice(5, 7) + c.slice(0, 4)) === n(m[1] + m[2] + m[3])); return hit.length === 1 ? hit[0] : null; };
exports.parse = (num, times, sum, date, group, cands) => { // тексти з картинки → { date, segs } або помилка
  if (num.replace(/\D/g, '') !== String(group)) throw new Error('номер групи не збігся («' + num + '»)');
  const d = pickDate(date, cands); if (!d) throw new Error('дату не прочитано («' + date + '»)');
  const t = times.replace(/\s+/g, ''), lists = [[]]; let tot = 0, p = -1;
  if (t.replace(/\d{2}:\d{2}-\d{2}:\d{2}/g, '')) throw new Error('години прочитано не повністю («' + times + '»)');
  for (const m of t.matchAll(/(\d{2}):(\d{2})-(\d{2}):(\d{2})/g)) { const a = +m[1] + m[2] / 60; let b = +m[3] + m[4] / 60; if (b === 0) b = 24;
    if (![0, 30].includes(+m[2]) || ![0, 30].includes(+m[4]) || a === p || b <= a || b > 24) throw new Error('дивні години («' + times + '»)');
    if (a < p) lists.push([]); if (lists.length > 2) throw new Error('дивні години («' + times + '»)'); lists[lists.length - 1].push([a, b]); tot += b - a; p = b; }
  const s = /-(\d{1,2}(?:\.5)?)$/.exec(sum.replace(/\s+/g, '')); if (!s || Math.abs(+s[1] - Math.min(tot, 24)) > 0.01) throw new Error('сума годин не збіглася (' + tot + ' і «' + sum + '»)');
  return { date: d, lists }; };
// у клітинці можуть бути обидві підгрупи підряд: спершу N.2, потім N.1 (звірено з «Ясно»); межа — там, де години йдуть назад
const back = t => { let p = -1; for (const m of t.matchAll(/(\d{2}):(\d{2})-(\d{2}):(\d{2})/g)) { const a = +m[1] + m[2] / 60; if (a < p) return true; p = +m[3] + m[4] / 60 || 24; } return false; };
const MU = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
exports.textDate = (t, cands) => { // дата з тексту поста: «31.12», «31 грудня»; лише якщо вона одна й близька до дня поста
  const f = new Set(); for (const m of t.matchAll(/(?<!\d)(\d{1,2})\.(\d{2})(?!\d)/g)) f.add(m[2] + '-' + m[1].padStart(2, '0')); for (const m of t.toLowerCase().matchAll(new RegExp('(\\d{1,2})\\s+(' + MU.join('|') + ')', 'g'))) f.add(String(MU.indexOf(m[2]) + 1).padStart(2, '0') + '-' + m[1].padStart(2, '0'));
  const hit = cands.filter(c => f.has(c.slice(5))); if (hit.length || f.size) return hit.length === 1 ? hit[0] : null;
  const a = /на сьогодні/i.test(t), b = /на завтра/i.test(t); return a !== b ? (a ? cands[1] : cands[2]) : null; }; // cands = [вчора, день поста, завтра]
// блакитні рамки клітинок уздовж лівого краю → верх кожного ряду (в одиницях еталона); шапка картинки може бути обрізана
const rowsOf = async (src, W, H) => { const k = BW / W, b = await new Promise((ok, no) => execFile('convert', ['jpeg:' + src, '-crop', Math.max(2, Math.round(12 / k)) + 'x' + H + '+' + Math.round(117 / k) + '+0', '+repage', '-filter', 'Box', '-resize', '1x' + H + '!', '-depth', '8', 'rgb:-'], { encoding: 'buffer', timeout: 20000, maxBuffer: 1 << 20 }, (e, o) => (e ? no(Object.assign(new Error('convert'), { tool: e.code === 'ENOENT' })) : ok(o))));
  if (b.length !== H * 3) throw new Error('не графік груп');
  const v = Array.from({ length: H }, (_, y) => Math.max(0, b[y * 3 + 2] - b[y * 3])), HH = H * k, P = 258.9, mean = (a, z) => { const p = Math.max(0, Math.round(a / k)), q = Math.min(H, Math.max(p + 1, Math.round(z / k))); let t = 0; for (let y = p; y < q; y++) t += v[y]; return q > p ? t / (q - p) : 0; };
  let best = { s: -1 }; for (let f = 0; f < P; f += 1) { let s = 0, n = 0; for (let y = f; y + P < HH; y += P) { s += mean(y + 6, y + 236) - 2 * mean(y + 246, y + 255); n++; } s /= n || 1; if (s > best.s) best = { s, f }; }
  if (best.s < 8) throw new Error('не графік груп'); const R = []; for (let y = best.f; y + 225 < HH; y += P) if (mean(y + 6, y + 225) > 7 && mean(y + 6, y + 40) > 7) R.push(y); else if (R.length) break;
  if (R.length < 5 || R.length > 9) throw new Error('інша розмітка'); return R; };
exports.read = async (buf, group, cands, text, sub) => {
  const sz = exports.jpegSize(buf); if (!exports.looksLike(sz)) throw new Error('не графік');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocr-')), src = path.join(dir, 'a.jpg'), W = sz.w, H = sz.h, up = Math.round(200 * BW / W); fs.writeFileSync(src, buf);
  let n = 0; const T = async (x, y, w, h, wl, psm) => { const o = path.join(dir, 'c' + n++ + '.png');
    await run('convert', ['-limit', 'memory', '128MiB', '-limit', 'map', '256MiB', 'jpeg:' + src, '-crop', `${Math.round(w / BW * W)}x${Math.round(h / BW * W)}+${Math.round(x / BW * W)}+${Math.round(y / BW * W)}`, '+repage', '-colorspace', 'Gray', '-filter', 'Lanczos', '-resize', up + '%', 'png:' + o]);
    return (await run('tesseract', [o, '-', '--psm', psm, '-l', 'eng', '-c', 'tessedit_char_whitelist=' + wl])).trim(); };
  try { const R = await rowsOf(src, W, H), c = (group - 1) % 2, r = Math.floor((group - 1) / 2), x = 52 + c * 640, y = R[r]; if (y == null) throw new Error('немає рядка групи'); const head = R[0] > 170, td = head ? null : exports.textDate(text || '', cands); if (!head && !td) throw new Error('на картинці немає дати, у тексті поста теж');
    const times = (X, Y) => T(X + 92, Y + 20, 470, 150, '0123456789:-', '6');
    const g = exports.parse(await T(x + 4, y + 8, 76, 60, '0123456789', '7'), await times(x, y), await T(x + 300, y + 172, 262, 46, '+-0123456789.', '7'), head ? await T(95, R[0] - 73, 200, 42, '0123456789.', '7') : td.split('-').reverse().join('.'), group, cands);
    if (g.lists.length === 2) return { date: g.date, segs: g.lists[sub === 2 ? 0 : 1], other: g.lists[sub === 2 ? 1 : 0] };
    // один перелік: якщо в інших клітинках підгрупи різняться, то й тут можуть бути склеєні дві — не вгадуємо
    for (let q = 0; q < R.length * 2; q++) if (q !== group - 1 && back(await times(52 + (q % 2) * 640, R[Math.floor(q / 2)]))) throw new Error('підгрупи різняться, а для групи ' + group + ' межі не видно');
    return { date: g.date, segs: g.lists[0] };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); } };
