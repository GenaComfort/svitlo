'use strict';
// Мінімальний MQTT-брокер (3.1.1 / 3.1) без залежностей: приймає публікації датчиків smart-MAIC
// (топіки «<номер пристрою>.<параметр>», напр. 1728053249.V1) і віддає зібрані кадри в onFrame.
const net = require('net');

const NAME = /^(rKWh|rWh|rW|KWh|Wh|PF|V|A|W|T)(\d)?$/;
const MAX_LEN = 65536, FLUSH_MS = 1500, TAIL = 40;

function put(P, name, val) { // записує значення параметра: V1 -> P.V[0], T -> P.T
  const m = NAME.exec(name); if (!m || !Number.isFinite(val)) return false;
  const k = m[1], i = m[2] ? +m[2] - 1 : 0;
  if (k === 'T') { P.T = val; return true; }
  if (i < 0 || i > 2) return false;
  (P[k] = P[k] || [])[i] = val; return true;
}

function putJson(P, obj, depth) { // «JSON»: усі дані одним повідомленням; ключі ті самі, що й у топіків (структура може бути вкладеною)
  if (!obj || typeof obj !== 'object' || (depth || 0) > 3) return;
  for (const [k, v] of Object.entries(obj)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) { putJson(P, v, (depth || 0) + 1); continue; }
    if (Array.isArray(v)) { v.forEach((x, i) => put(P, k + (i + 1), +x)); continue; }
    put(P, k, +v);
  }
}

exports.put = put;
exports.start = function (o) {
  const tail = [], lastBy = {}, pend = {}, fails = {}, stats = { conns: 0, msgs: 0, lastMsg: 0, clients: 0 };
  const socks = new Set();
  const log = o.log || (() => {});
  function flush(id) { const p = pend[id]; delete pend[id]; if (p && Object.keys(p.P).length) try { o.onFrame(id, p.P, p.ip, Date.now()); } catch (e) { log('mqtt frame: ' + e.message); } }
  function publish(sock, topic, payload) {
    stats.msgs++; stats.lastMsg = Date.now();
    const s = payload.toString('utf8'), parts = topic.split(/[./]/), name = parts.pop(), id = (parts.pop() || '').trim();
    tail.push({ ts: stats.lastMsg, topic: topic.slice(0, 80), payload: s.slice(0, 400), ip: sock.ip }); if (tail.length > TAIL) tail.shift();
    if (id && (name === 'JSON' || !lastBy[id] || lastBy[id].topic.endsWith('/JSON') === false)) lastBy[id] = { ts: stats.lastMsg, topic: topic.slice(0, 80), payload: s.slice(0, 600), ip: sock.ip };
    if (!/^\d{4,14}$/.test(id)) return;
    const p = pend[id] || (pend[id] = { P: {}, ip: sock.ip, t: setTimeout(() => flush(id), FLUSH_MS) });
    if (name === 'JSON') { try { putJson(p.P, JSON.parse(s)); } catch (e) { /* не JSON: ігноруємо */ } }
    else put(p.P, name, parseFloat(s.trim().replace(',', '.')));
  }
  const srv = net.createServer(sock => {
    sock.ip = (sock.remoteAddress || '').replace('::ffff:', '');
    if (socks.size >= 60 || (fails[sock.ip] || []).filter(t => Date.now() - t < 6e5).length >= 10) return sock.destroy();
    socks.add(sock); stats.conns++; stats.clients = socks.size;
    let buf = Buffer.alloc(0), ok = false, ka = 0;
    sock.setNoDelay(true); sock.setTimeout(10000); // до CONNECT чекаємо 10 с
    const send = (...b) => { try { sock.write(Buffer.from(b)); } catch (e) { /* закрито */ } };
    const bad = () => { (fails[sock.ip] = (fails[sock.ip] || []).filter(t => Date.now() - t < 6e5)).push(Date.now()); sock.destroy(); };
    sock.on('timeout', () => sock.destroy());
    sock.on('error', () => {});
    sock.on('close', () => { socks.delete(sock); stats.clients = socks.size; });
    sock.on('data', d => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 2) {
        let len = 0, mul = 1, i = 1, b;
        do { if (i >= buf.length) return; b = buf[i++]; len += (b & 127) * mul; mul *= 128; if (i > 5) return bad(); } while (b & 128);
        if (len > MAX_LEN) return bad();
        if (buf.length < i + len) return; // пакет ще не весь
        const type = buf[0] >> 4, flags = buf[0] & 15, body = buf.subarray(i, i + len); buf = buf.subarray(i + len);
        if (!ok && type !== 1) return bad();
        if (type === 1) { // CONNECT
          try {
            let p = 0; const nl = body.readUInt16BE(p); p += 2; const proto = body.toString('latin1', p, p + nl); p += nl; const lvl = body[p++], cf = body[p++]; ka = body.readUInt16BE(p); p += 2;
            const str = () => { const l = body.readUInt16BE(p); p += 2; const s = body.toString('utf8', p, p + l); p += l; return s; };
            str(); // clientId
            if (cf & 4) { str(); const wl = body.readUInt16BE(p); p += 2 + wl; } // will topic + message
            const user = cf & 128 ? str() : '', pass = cf & 64 ? (() => { const l = body.readUInt16BE(p); p += 2; const s = body.toString('utf8', p, p + l); p += l; return s; })() : '';
            if ((proto !== 'MQTT' && proto !== 'MQIsdp') || (lvl !== 3 && lvl !== 4)) { send(0x20, 2, 0, 1); return sock.end(); }
            if (user !== o.user || pass !== o.pass) { send(0x20, 2, 0, 5); (fails[sock.ip] = fails[sock.ip] || []).push(Date.now()); return sock.end(); }
            ok = true; sock.setTimeout(ka ? ka * 1500 : 300000); send(0x20, 2, 0, 0);
          } catch (e) { return bad(); }
        } else if (type === 3) { // PUBLISH
          try {
            const qos = (flags >> 1) & 3; let p = 0; const tl = body.readUInt16BE(p); p += 2; const topic = body.toString('utf8', p, p + tl); p += tl;
            let pid = 0; if (qos) { pid = body.readUInt16BE(p); p += 2; }
            publish(sock, topic, body.subarray(p));
            if (qos === 1) send(0x40, 2, pid >> 8, pid & 255); else if (qos === 2) send(0x50, 2, pid >> 8, pid & 255);
          } catch (e) { return bad(); }
        } else if (type === 6) { send(0x70, 2, body[0], body[1]); // PUBREL → PUBCOMP
        } else if (type === 8) { // SUBSCRIBE: підтверджуємо (команди приладам не шлемо)
          try { let p = 2, n = 0; while (p < body.length) { const l = body.readUInt16BE(p); p += 2 + l + 1; n++; } send(0x90, 2 + n, body[0], body[1], ...new Array(n).fill(0)); } catch (e) { return bad(); }
        } else if (type === 10) { send(0xb0, 2, body[0], body[1]); // UNSUBSCRIBE
        } else if (type === 12) { send(0xd0, 0); // PINGREQ
        } else if (type === 14) { return sock.end(); } // DISCONNECT
      }
    });
  });
  srv.on('error', e => log('MQTT: ' + e.message));
  srv.listen(o.port, () => log('MQTT-приймач слухає порт ' + o.port));
  return { stats, tail, lastBy, close: () => srv.close() };
};
