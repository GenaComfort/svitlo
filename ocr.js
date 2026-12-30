'use strict';
// Читання картинки «Графік відключень · Дніпропетровська область» (оформлення Energy-UA): клітинка групи → інтервали без світла.
// Приймаємо лише те, що пройшло всі перевірки: формат, номер групи, дата, порядок інтервалів і сума годин «−N» у клітинці.
const { execFile } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const run = (c, a) => new Promise((ok, no) => execFile(c, a, { timeout: 30000, maxBuffer: 1 << 20 }, (e, so) => (e ? no(Object.assign(new Error(c + ': ' + (e.code === 'ENOENT' ? 'не встановлено' : 'помилка')), { tool: e.code === 'ENOENT' })) : ok(so))));
const BW = 1328, BH = 2561; // розмітка еталонної картинки
exports.jpegSize = b => { // ширина/висота з заголовка JPEG
  if (!b || b.length < 4 || b[0] !== 0xFF || b[1] !== 0xD8) return null;
  for (let i = 2; i + 9 < b.length;) { if (b[i] !== 0xFF) return null; const m = b[i + 1]; if (m === 0xFF) { i++; continue; } if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) }; i += 2 + b.readUInt16BE(i + 2); }
  return null; };
exports.looksLike = s => !!s && s.w >= 380 && s.h >= 740 && s.h <= 4000 && Math.abs(s.w / s.h - BW / BH) < 0.02;
// cands — можливі дати 'РРРР-ММ-ДД' (навколо дня поста); шрифт дати дрібний, «1» і «7» можуть плутатися, тож порівнюємо їх як одне
const pickDate = (t, cands) => { const m = /(\d{2})\.?(\d{2})\.?(20\d{2})/.exec(t.replace(/\s/g, '')); if (!m) return null; const n = x => x.replace(/7/g, '1'), hit = cands.filter(c => n(c.slice(8) + c.slice(5, 7) + c.slice(0, 4)) === n(m[1] + m[2] + m[3])); return hit.length === 1 ? hit[0] : null; };
exports.parse = (num, times, sum, date, group, cands) => { // тексти з картинки → { date, segs } або помилка
  if (num.replace(/\D/g, '') !== String(group)) throw new Error('номер групи не збігся («' + num + '»)');
  const d = pickDate(date, cands); if (!d) throw new Error('дату не прочитано («' + date + '»)');
  const t = times.replace(/\s+/g, ''), segs = []; let tot = 0, p = -1;
  if (t.replace(/\d{2}:\d{2}-\d{2}:\d{2}/g, '')) throw new Error('години прочитано не повністю («' + times + '»)');
  for (const m of t.matchAll(/(\d{2}):(\d{2})-(\d{2}):(\d{2})/g)) { const a = +m[1] + m[2] / 60; let b = +m[3] + m[4] / 60; if (b === 0) b = 24;
    if (![0, 30].includes(+m[2]) || ![0, 30].includes(+m[4]) || a <= p || b <= a || b > 24) throw new Error('дивні години («' + times + '»)'); segs.push([a, b]); tot += b - a; p = b; }
  const s = /-(\d{1,2}(?:\.5)?)$/.exec(sum.replace(/\s+/g, '')); if (!s || Math.abs(+s[1] - tot) > 0.01) throw new Error('сума годин не збіглася (' + tot + ' і «' + sum + '»)');
  return { date: d, segs }; };
exports.read = async (buf, group, cands) => {
  const sz = exports.jpegSize(buf); if (!exports.looksLike(sz)) throw new Error('не графік');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocr-')), src = path.join(dir, 'a.jpg'), W = sz.w, H = sz.h, up = Math.round(200 * BW / W); fs.writeFileSync(src, buf);
  let n = 0; const T = async (x, y, w, h, wl, psm) => { const o = path.join(dir, 'c' + n++ + '.png');
    await run('convert', ['-limit', 'memory', '128MiB', '-limit', 'map', '256MiB', 'jpeg:' + src, '-crop', `${Math.round(w / BW * W)}x${Math.round(h / BH * H)}+${Math.round(x / BW * W)}+${Math.round(y / BH * H)}`, '+repage', '-colorspace', 'Gray', '-filter', 'Lanczos', '-resize', up + '%', 'png:' + o]);
    return (await run('tesseract', [o, '-', '--psm', psm, '-l', 'eng', '-c', 'tessedit_char_whitelist=' + wl])).trim(); };
  try { const c = (group - 1) % 2, r = Math.floor((group - 1) / 2), x = 52 + c * 640, y = 199 + r * 258.9;
    return exports.parse(await T(x + 4, y + 8, 76, 60, '0123456789', '7'), await T(x + 92, y + 20, 470, 150, '0123456789:-', '6'), await T(x + 300, y + 172, 262, 46, '+-0123456789.', '7'), await T(95, 126, 200, 42, '0123456789.', '7'), group, cands);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); } };
