'use strict';
// Тексти постів каналів: 1) графік групи годинами; 2) обіцяний час увімкнення («Групи ДТЕК 15, 17 та 18 — відновлення … до 23:30»).
const unent = t => t.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&#x27;/g, "'").replace(/&#(\d{1,6});/g, (_, n) => { try { return String.fromCodePoint(+n); } catch (e) { return ' '; } }).replace(/&amp;/g, '&');
exports.clean = h => unent(h.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div)>/gi, '\n').replace(/<[^>]+>/g, '')).replace(/[ \t\u00a0]+/g, ' ').slice(0, 4000);
const SEP = '(?:\\s*(?:,|;|та|і|й|и|/|\\+)\\s*|\\s+)', NUM = '\\d{1,2}(?:\\.\\d)?', LIST = NUM + '(?:' + SEP + NUM + ')*';
const mine = (list, group) => { const n = list.match(/\d{1,2}(?:\.\d)?/g) || [], g = String(group); return n.includes(g) || n.includes(g.split('.')[0]); };
exports.promise = (t, group) => { // → { kind: 'до' | 'після' | 'близько', h } або null
  const x = t.replace(/\s+/g, ' '), re = new RegExp('(?:(?:груп|черг)[а-яіїє]*\\s+(?:ДТЕК\\s+)?|(?<![а-яіїєґ])[ву]\\s+(?=\\d{1,2}\\.\\d(?!\\d)))(' + LIST + ')(?!\\d|[:.]\\d)', 'gi'), hits = [...x.matchAll(re)]; let out = null;
  hits.forEach((m, i) => { if (!mine(m[1], group)) return; const e = i + 1 < hits.length ? hits[i + 1].index : x.length, part = x.slice(m.index, Math.min(e, m.index + 260)); if (/ЦЕК/.test(part)) return;
    const q = /(?:відновлен|відновит|спроб[аиу]|увімкн|включен|з['’ʼ]явит|поверн)[^.!?:]{0,90}?\s(до|після|близько|об?|на|з)\s*(\d{1,2}):(\d{2})(?!\s*[-–—]\s*\d)/i.exec(part); if (!q || +q[2] > 24 || +q[3] > 59) return;
    const k = q[1].toLowerCase(); out = { kind: k === 'до' || k === 'після' || k === 'з' ? k : 'близько', h: +q[2] % 24 + q[3] / 60 }; });
  return out; };
exports.sched = (t, group) => { // → інтервали без світла для групи або null
  if (!/відключ|вимкн|ГПВ|без світла|світла (?:не буде|немає|нема)/i.test(t) || /світло (?:буде|є)|години зі світлом|графік увімкн/i.test(t)) return null;
  const L = t.split('\n').map(s => s.trim()).filter(Boolean), H = new RegExp('^[^\\dа-яіїєґ]*(?:(?:груп|черг)[а-яіїє]*\\s*(?:ДТЕК\\s*)?)?№?\\s*(' + LIST + ')(?!\\d|:\\d)\\s*(груп[а-яіїє]*|черг[а-яіїє]*)?\\s*(?:ДТЕК)?\\s*(?:[:—–-]|$)', 'i');
  const RG = /(\d{1,2}):(\d{2})\s*(?:[-–—]|до)\s*(\d{1,2}):(\d{2})/g, blocks = [];
  for (const s of L) { const m = H.exec(s), named = m && (/груп|черг/i.test(m[0]) || /\.\d/.test(m[1])); if (named) blocks.push({ list: m[1], s: s.slice(m[0].length) }); else if (blocks.length) blocks[blocks.length - 1].s += ' ' + s; }
  const own = blocks.filter(b => (b.list.match(/\d{1,2}(?:\.\d)?/g) || []).includes(String(group))), b = own.length ? own : blocks.filter(z => mine(z.list, group)); if (b.length !== 1) return null;
  const segs = []; let p = -1; for (const m of b[0].s.matchAll(RG)) { const a = +m[1] + m[2] / 60; let e = +m[3] + m[4] / 60; if (e === 0) e = 24; if (![0, 30].includes(+m[2]) || ![0, 30].includes(+m[4]) || a < p || e <= a || e > 24) return null; if (a === p) segs[segs.length - 1][1] = e; else segs.push([a, e]); p = e; }
  return segs.length ? segs : null; };
