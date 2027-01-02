'use strict';
// Адмін-панель: завантаження PDF-розрахунку, графік відключень, PIN-коди квартир, стан системи.
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = n => { n = Math.round(+n) || 0; return (n < 0 ? '−' : '') + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); };
const app = $('app');
let info = null, pending = null, msg = {};

async function api(url, opt) {
  const r = await fetch(url, Object.assign({ cache: 'no-store' }, opt));
  let d = {}; try { d = await r.json(); } catch (_) {}
  if (r.status === 401 && url !== '/api/login') { info = null; render(); throw new Error('Потрібен вхід'); }
  if (!r.ok) throw new Error(d.error || ('Помилка ' + r.status));
  return d;
}
const post = (url, obj) => api(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj || {}) });
const say = (k, t, bad) => { msg[k] = t ? { t, bad } : null; const el = $('m-' + k); if (el) { el.className = bad ? 'err' : 'okt'; el.textContent = t || ''; } };

async function refresh() { try { info = await api('/api/admin/info'); } catch (_) { info = null; } render(); }

function login() {
  app.innerHTML = `<header class="hd"><div><h1>Адмін</h1><p>Світло · керування даними</p></div></header>
<section class="c"><p class="cap" style="margin:0 0 8px">Пароль адміністратора</p><input id="pw" type="password" autocomplete="current-password" aria-label="Пароль"><p id="m-login" class="err"></p><div style="margin-top:10px"><button class="btn" id="go">Увійти</button></div></section>`;
  const go = async () => { try { await post('/api/login', { password: $('pw').value }); await refresh(); } catch (e) { say('login', e.message === 'bad password' ? 'Невірний пароль' : e.message, 1); } };
  $('go').onclick = go; $('pw').onkeydown = e => { if (e.key === 'Enter') go(); };
}

function render() {
  if (!info) return login();
  const ago = s => s == null ? 'немає' : s < 90 ? s + ' с тому' : Math.round(s / 60) + ' хв тому';
  const modeT = { city: 'місто', gen: 'генератор', off: 'світла немає', unknown: 'немає даних' }[info.mode];
  app.innerHTML = `<header class="hd"><div><h1>Адмін</h1><p><a class="lnk" href="/">← на сайт</a> · <a class="lnk" href="#" id="out">вийти</a></p></div></header>
<section class="c"><div class="ch">Стан системи</div>
<div class="row"><span>Живлення зараз</span><b>${modeT}</b></div>
<div class="row"><span>Датчик «місто»</span><b>${ago(info.dev.city)}</b></div>
<div class="row"><span>Датчик «генератор»</span><b>${ago(info.dev.generator)}</b></div>
<div class="row"><span>Квартир у базі</span><b>${info.apts}</b></div>
<div class="row"><span>Місяці розрахунку</span><b>${info.months.length ? info.months.join(', ') : 'немає'}</b></div>
<div class="row"><span>PIN-кодів видано</span><b>${info.pins}</b></div>
${info.ingestKey ? '' : '<p class="err">Не задано INGEST_KEY: датчики не зможуть передавати дані.</p>'}${info.demo ? '<p class="cap">Увімкнено DEMO: дані імітуються.</p>' : ''}</section>

<section class="c"><div class="ch">Зведення по будинку</div><div id="sumbox"><p class="cap">Завантаження…</p></div></section>

<section class="c" id="fmsec"><div class="ch">Режим вручну (аварійно)</div><p class="cap" style="margin:6px 0 8px">Зазвичай режим визначається автоматично за датчиком D101. Якщо датчик збоїть, тимчасово встановіть режим вручну: він сам повернеться в «Авто» після вибраного часу. Від режиму залежить, куди записуються кВт (місто чи генератор).</p>
<div id="fmst" class="cap" style="margin-bottom:8px">…</div>
<div class="two"><label class="sel"><span class="cap">Тривалість</span><select id="fmmin"><option value="15">15 хв</option><option value="30" selected>30 хв</option><option value="60">1 год</option><option value="120">2 год</option></select></label></div>
<div class="two" style="margin-top:8px"><button class="btn alt" id="fmcity">🟢 Місто</button><button class="btn alt" id="fmgen">🟡 Генератор</button></div><button class="btn" id="fmauto" style="margin-top:8px;width:100%">Авто (за датчиками)</button><p id="m-fm" class="err"></p></section>

<section class="c"><div class="ch">1. Розрахунок за місяць (PDF)</div>
<p class="cap" style="margin:6px 0 10px">Завантажте PDF у тому ж форматі, що й «Расчёт за ноябрь 2026». Спочатку ви побачите, що розпізнано, і підтвердите запис.</p>
<input id="pdf" type="file" accept="application/pdf" aria-label="PDF розрахунку"><p id="m-pdf" class="err"></p><div id="prev"></div></section>

<section class="c"><div class="ch">2. Графік відключень</div>
<p class="cap" style="margin:6px 0 10px">Вставте текст графіка з бота (блоки «Сьогодні, дд.мм» і «Завтра, дд.мм»). Поточна група: ${esc(info.group)}. Є дні: ${info.sched.length ? info.sched.join(', ') : 'немає'}.</p>
<p class="cap" style="margin:0 0 10px">Графік завантажується автоматично з «Ясно» і з постів (картинок і текстів) у Telegram-каналах: діє той, що з’явився першим. <button class="btn" id="autogo" style="margin-left:6px">Оновити зараз</button></p>
${(info.tgImg || []).map(x => { const hm = t => new Date(t).toLocaleString('uk-UA', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }), R = { applied: 'застосовано', same: 'збігається з чинним', old: 'старіший за чинний', day: 'інший день' }; return '<p class="cap" style="margin:0 0 6px">@' + esc(x.c) + ': ' + (x.ts ? (x.ok ? '✓ ' : '✗ ' + esc(x.err || '') + ' ') + hm(x.ts) : 'ще не запускалось') + (x.read ? '; прочитано на ' + esc(x.read.date.slice(8) + '.' + x.read.date.slice(5, 7)) + ': ' + esc(x.read.txt) + ' (' + (R[x.read.res] || '') + ', пост ' + hm(x.read.pts) + ')' : x.ts ? '; графіків ще не було' : '') + (x.bad ? '; остання картинка не прочитана: ' + esc(x.bad.msg) : '') + '</p>'; }).join('')}
${info.yasno ? '<p class="cap" style="margin:0 0 10px">Ясно (API, кожні ' + info.yasno.every + ' с): ' + (info.yasno.ts ? (info.yasno.ok ? '✓ ' : '✗ ') + esc(info.yasno.msg) + ', ' + new Date(info.yasno.ts).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + (info.yasno.updatedOn ? '; графік оновлено оператором ' + new Date(info.yasno.updatedOn).toLocaleString('uk-UA', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '') : 'ще не запускалось') + '</p>' : ''}
<textarea id="sch" placeholder="Сьогодні, 15.12&#10;🔴 00:00–01:30 · 1 год 30 хв&#10;..." aria-label="Текст графіка"></textarea><p id="m-sch" class="err"></p><div style="margin-top:10px"><button class="btn" id="schgo">Зберегти графік</button></div></section>

<section class="c"><div class="ch">3. PIN-коди квартир</div>
<p class="cap" style="margin:6px 0 10px">PIN потрібен жильцю, щоб бачити фінанси своєї квартири. Коди можна переглянути в будь-який момент у списку нижче. Старі коди, видані раніше, відновити неможливо: їх треба перегенерувати.</p>
<div class="stack"><button class="btn" id="pinnew">Видати коди тим, у кого їх ще немає</button><button class="btn alt" id="pinall">Перегенерувати всі коди</button></div><p id="m-pin" class="err"></p><div id="pins"></div><details id="pindet" style="margin-top:10px"><summary style="cursor:pointer;font-weight:700;padding:8px 0">Показати PIN-коди квартир</summary><div id="pinlist"></div></details></section>

<section class="c"><div class="ch">4. Редагувати дані місяця вручну</div>
<p class="cap" style="margin:6px 0 10px">Відкрийте вже завантажений місяць, виправте числа й збережіть. «Споживання», «Всього» та «Залишок» рахуються самі: споживання = кінець − початок, всього = за місяць + інші, залишок = баланс − всього.</p>
<div class="stack"><select id="edm" aria-label="Місяць" style="font:inherit;min-height:44px;border:1px solid var(--bd);border-radius:12px;background:var(--card);color:inherit;padding:8px 12px">${info.months.length ? info.months.slice().reverse().map(m => `<option value="${esc(m)}">${esc(m)}</option>`).join('') : '<option value="">немає місяців</option>'}</select><button class="btn alt" id="edopen">Відкрити для редагування</button></div><p id="m-ed" class="err"></p><div id="edbox"></div></section>

<section class="c"><div class="ch">5. Квартири: додати або видалити</div>
<p class="cap" style="margin:6px 0 10px">Нова квартира додається з нульовими даними в останній місяць. Видалення прибирає квартиру, її PIN і рядок в останньому місяці (старі місяці не змінюються).</p>
<div class="stack"><input id="aptn" placeholder="Номер, наприклад 8/12" aria-label="Номер квартири"><div class="two"><button class="btn" id="aptadd">Додати</button><button class="btn alt" id="aptdel">Видалити</button></div></div><p id="m-apt" class="err"></p>
<div class="ch" style="margin-top:14px;font-size:14px">Квартири без генератора</div><p class="cap" style="margin:4px 0 8px">Бачать лише, чи є світло, графік, години без світла і сповіщення. Без кВт, фінансів і генератора. Демо такого вигляду: квартира 0/1, PIN 0000.</p>
<div id="nglist" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px">${(info.nogen || []).length ? info.nogen.map(a => `<button class="btn alt" style="padding:6px 12px;width:auto" data-ng="${esc(a)}">${esc(a)} ✕</button>`).join('') : '<span class="cap">немає</span>'}</div>
<div class="two"><input id="ngn" placeholder="Квартира, напр. 5/16" aria-label="Квартира без генератора"><button class="btn alt" id="ngadd">Позначити</button></div><p id="m-ng" class="err"></p></section>


<section class="c"><div class="ch">6. Резервна копія</div>
<p class="cap" style="margin:6px 0 10px">Усі дані одним файлом: квартири, місяці, PIN-коди, історія. Зберігайте файл у себе. Відновлення замінює всі поточні дані (попередня версія на сервері лишається як db.json.bak).</p>
<div class="stack"><a class="btn" href="/api/admin/backup" download>Завантажити резервну копію</a><input id="rest" type="file" accept="application/json" aria-label="Файл копії"><button class="btn alt" id="restgo">Відновити з файлу</button></div><p id="m-rest" class="err"></p></section>

<section class="c"><div class="ch">7. Сповіщення жильцям</div>${info.subsN ? `<p class="cap" style="margin:0 0 8px;font-weight:600">Підписано пристроїв: без квартири ${info.subsN.guest} · з квартирою ${info.subsN.apt} (квартир: ${info.subsN.aptN})</p>` : ''}<p class="cap" style="margin:0 0 8px">Надсилається всім, хто увімкнув сповіщення (та не вимкнув цей тип).</p><input id="pt" placeholder="Заголовок (необов’язково)" aria-label="Заголовок"><textarea id="pb" rows="3" placeholder="Текст повідомлення" aria-label="Текст" style="width:100%;margin-top:8px"></textarea><div class="stack" style="margin-top:8px"><button class="btn" id="psend">Надіслати</button></div><p id="pmsg" class="cap"></p></section>
<section class="c"><div class="ch">8. Службові сповіщення мені</div><p class="cap" style="margin:0 0 8px">Якщо датчики не передають дані понад 10 хв (весь будинок або окрема квартира). Вмикається на цьому пристрої.</p><div class="stack"><button class="btn" id="own1">Увімкнути на цьому пристрої</button><button class="btn alt" id="own2">Тестове службове</button><button class="btn alt" id="own0">Вимкнути</button></div><p id="ownm" class="cap"></p>${(info.ownLog || []).length ? '<div class="cap" style="margin-top:8px"><b>Останні службові</b>' + info.ownLog.map(x => '<div style="margin-top:6px">' + new Date(x.ts).toLocaleString('uk-UA', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + ' · ' + esc(x.t) + '<br>' + esc(x.b) + '</div>').join('') + '</div>' : ''}</section>
<section class="c"><div class="ch">9. Заправка генератора</div>
${(f => `<p class="cap" style="margin:6px 0 8px">Бака вистачає на ${f.tank} год роботи генератора. Додаток рахує час, поки працює генератор, після позначки «заправлено» і надсилає сповіщення за ${f.warn} год, а потім коли бак на межі.</p>
<p class="cap" style="margin:0 0 8px"><b>${f.has ? 'Заправлено ' + new Date(f.ts).toLocaleString('uk-UA', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + (f.motoMin != null ? ' (моточаси ' + (m => Math.floor(m / 60) + ' год ' + String(m % 60).padStart(2, '0') + ' хв')(f.motoMin) + ')' : f.moto != null ? ' (моточаси ' + f.moto + ' год)' : '') + ' · відпрацював ' + Math.floor(f.run / 60) + ' год ' + String(f.run % 60).padStart(2, '0') + ' хв · до заправки ≈ ' + Math.floor(f.left / 60) + ' год ' + String(f.left % 60).padStart(2, '0') + ' хв' : 'Заправку ще не позначено'}</b></p>
<div class="stack"><input id="fuu" type="number" inputmode="decimal" step="0.1" min="0" placeholder="Вже відпрацював після заправки, год (за потреби)" aria-label="Вже відпрацював"><button class="btn" id="fugo">⛽ Генератор заправлено</button>${f.has ? '<button class="btn alt" id="fucl">Скинути відлік</button>' : ''}</div><p id="m-fu" class="err"></p>
<p class="cap" style="margin:12px 0 6px">Налаштування сповіщень (адміну приходить завжди, якщо увімкнені службові сповіщення, розділ 8):</p>
<div class="stack"><p class="cap" style="margin:0">Бак вистачає на (годин роботи)</p><input id="fut" type="number" inputmode="decimal" step="0.5" min="1" value="${f.tank}" aria-label="Бак вистачає на, год"><p class="cap" style="margin:0">Нагадати після (годин роботи)</p><input id="fuw" type="number" inputmode="decimal" step="0.5" min="0.5" value="${f.warn}" aria-label="Нагадати після, год"><p class="cap" style="margin:0">Чергові квартири (через кому): їм приходить пуш із кнопкою «Заправлено», у кабінеті червоний банер і кнопка</p><input id="fua" placeholder="напр. 1/20, 3/5" value="${esc(f.apts.join(', '))}"><button class="btn alt" id="fusv">Зберегти налаштування</button></div><p id="m-fu2" class="err"></p>`)(info.fuel || { tank: 10, warn: 9, apts: [] })}<div class="mh" style="margin-top:14px;border-top:1px solid var(--line);padding-top:12px"><b>Моточаси генератора</b>
<p class="cap" style="margin:6px 0 10px">Показання на панелі керування генератора (загальний «пробіг»). Внесіть один раз (і за потреби звіряйте, наприклад раз на місяць). Між внесеннями додаток сам додає моточаси за датчиками.</p>
<p class="cap" style="margin:0 0 8px">${info.genMeter ? '<b>Зараз ≈ ' + (m => Math.floor(m / 60) + ' год ' + String(m % 60).padStart(2, '0') + ' хв')(info.genMeter.min) + '</b><br>Внесено ' + (m => Math.floor(m / 60) + ' год ' + String(m % 60).padStart(2, '0') + ' хв')(Math.round(info.genMeter.v * 60)) + ' ('  + new Date(info.genMeter.ts).toLocaleString('uk-UA', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + '), відтоді додано ' + (m => Math.floor(m / 60) + ' год ' + String(m % 60).padStart(2, '0') + ' хв')(info.genMeter.addMin) + ' за датчиками.' : 'Ще не внесено.'}</p>
<div class="stack"><div style="display:flex;gap:8px"><input id="gmv" type="number" inputmode="numeric" step="1" min="0" placeholder="Години" aria-label="Години" style="flex:2;min-width:0"><input id="gmm" type="number" inputmode="numeric" step="1" min="0" max="59" placeholder="Хвилини" aria-label="Хвилини" style="flex:1;min-width:0"></div><button class="btn" id="gmgo">Зберегти показання</button></div><p id="m-gm" class="err"></p></div>
</section>

<section class="c"><div class="ch">10. ТО генератора</div><div id="svcv" style="margin:4px 0 10px"></div>
<label class="cap">Останнє ТО — на скільки моточасів</label><div style="display:flex;gap:8px;margin-top:4px"><input id="svh" type="number" inputmode="numeric" step="1" min="0" placeholder="Години" aria-label="Години" style="flex:2;min-width:0"><input id="svm" type="number" inputmode="numeric" step="1" min="0" max="59" placeholder="Хвилини" aria-label="Хвилини" style="flex:1;min-width:0"></div>
<label class="cap" style="display:block;margin-top:8px">ТО кожні, моточасів<input id="sve" type="number" inputmode="numeric" step="1" min="1" style="display:block;width:100%;box-sizing:border-box;margin-top:4px"></label>
<button class="btn" id="svgo" style="width:100%;margin-top:8px">Зберегти</button><p id="m-sv" class="err"></p></section>
<section class="c"><div class="ch">11. Датчики (MQTT)</div>
${(m => `<p class="cap" style="margin:6px 0 8px">${m.on ? 'Приймач працює. У датчику (розділ «MQTT Клієнт»): адреса й порт з Railway TCP, логін <b>' + esc(m.user) + '</b>, пароль із змінної MQTT_PASS. Підключень зараз: ' + m.stats.clients + ', повідомлень: ' + m.stats.msgs + (m.stats.lastMsg ? ', останнє ' + new Date(m.stats.lastMsg).toLocaleTimeString('uk-UA') : '') + '.' : 'Приймач вимкнений: задайте змінні MQTT_PORT і MQTT_PASS у Railway.'}</p>
${m.devs.length ? m.devs.map(d => `<div class="row"><span>${esc(d.id)} · ${d.role === 'city' ? 'D101 (місто)' : 'квартира ' + esc(d.apt)}<div class="cap" id="mqts-${esc(d.id)}">${d.ts ? 'дані ' + new Date(d.ts).toLocaleTimeString('uk-UA') : 'даних ще не було'}</div></span><button class="btn s" data-mq-del="${esc(d.id)}">Видалити</button></div>`).join('') : '<p class="cap">Пристроїв ще не додано.</p>'}
${m.seen.length ? '<p class="cap" style="margin:10px 0 4px">Невідомі пристрої, що вже надсилають дані (додайте їх нижче):</p>' + m.seen.map(x => `<div class="row"><span>${esc(x.id)}<div class="cap">${esc(x.keys.join(', '))} · ${new Date(x.ts).toLocaleTimeString('uk-UA')}</div></span><button class="btn s" data-mq-fill="${esc(x.id)}">Підставити</button></div>`).join('') : ''}
<div class="stack" style="margin-top:10px"><input id="mqid" inputmode="numeric" placeholder="Номер пристрою (10 цифр)"><select id="mqrole"><option value="apt">Квартира (D103)</option><option value="city">Місто (D101)</option></select><input id="mqapt" placeholder="Квартира, напр. 1/20"><button class="btn" id="mqgo">Додати пристрій</button></div><p id="m-mq" class="err"></p>
${m.fix && m.fix.out && m.fix.out.length ? '<p class="cap" style="margin:8px 0">Виправлено зайві кВт від розірваних кадрів: ' + m.fix.out.map(x => esc(x.a) + ' −' + x.E + ' кВт').join(', ') + '</p>' : ''}${(m.lastBy || []).length ? '<p class="cap" style="margin:10px 0 4px">Останнє від кожного пристрою:</p><pre id="mqlast" style="font-size:11px;white-space:pre-wrap;word-break:break-all;margin:0 0 6px">' + m.lastBy.map(t => esc(t.id + ' · ' + new Date(t.ts).toLocaleTimeString('uk-UA') + '\n' + t.topic + ' = ' + t.payload)).join('\n\n') + '</pre>' : ''}${m.tail.length ? '<p class="cap" style="margin:10px 0 4px">Останні повідомлення (для перевірки формату):</p><pre style="font-size:11px;white-space:pre-wrap;word-break:break-all;margin:0;max-height:220px;overflow:auto">' + m.tail.map(t => esc(new Date(t.ts).toLocaleTimeString('uk-UA') + ' ' + t.topic + ' = ' + t.payload)).join('\n') + '</pre>' : ''}`)(info.mqtt)}</section>

<section class="c"><div class="ch">12. Спожито за місяць (з 1 по 1 число)</div><p class="cap" style="margin:6px 0 8px">Дані з датчиків квартир за закритий місяць і показання генераторного лічильника на 1 число.</p><select id="mlsel" aria-label="Місяць"></select><div id="mlbox" style="margin-top:8px"><p class="cap">Завантаження…</p></div></section>
<section class="c"><div class="ch">13. Тариф міста (двозонний)</div><p class="cap" style="margin:4px 0 8px">Діє для всіх квартир. Нічні кВт рахуються за годинами з датчика.</p>
<div class="two"><label class="cap">Ціна вдень, грн/кВт<input id="ctd" type="number" step="0.01" min="0" inputmode="decimal" value="${info.ctar ? info.ctar.day : 4.32}" style="display:block;width:100%;box-sizing:border-box;margin-top:4px"></label><label class="cap">Коефіцієнт вночі<input id="ctk" type="number" step="0.01" min="0" max="1" inputmode="decimal" value="${info.ctar ? info.ctar.k : 0.5}" style="display:block;width:100%;box-sizing:border-box;margin-top:4px"></label></div>
<div class="two" style="margin-top:8px"><label class="cap">Ніч з (година)<input id="ctf" type="number" step="1" min="0" max="23" inputmode="numeric" value="${info.ctar ? info.ctar.from : 23}" style="display:block;width:100%;box-sizing:border-box;margin-top:4px"></label><label class="cap">до (година)<input id="ctt" type="number" step="1" min="0" max="23" inputmode="numeric" value="${info.ctar ? info.ctar.to : 7}" style="display:block;width:100%;box-sizing:border-box;margin-top:4px"></label></div>
<p class="cap" id="ctn" style="margin:8px 0"></p><button class="btn" id="ctgo" style="width:100%">Зберегти тариф</button><p id="m-ct" class="err"></p></section>
<section class="c"><div class="ch">14. Коригування кВт квартири</div><p class="cap" style="margin:6px 0 8px">Якщо через збій датчика кВт записались не туди: перенесіть їх між «місто» і «генератор» або спишіть зайве. Лічильник датчика (сума фаз) — для звірки: спожите за період = різниця його показань.</p>
<div class="two"><input id="kwa" placeholder="Квартира, напр. 2/34" aria-label="Квартира"><input id="kwd" type="date" aria-label="Дата"></div><button class="btn alt" id="kwshow" style="margin-top:8px;width:100%">Показати</button><div id="kwbox" class="cap" style="margin-top:8px"></div>
<div class="two" style="margin-top:8px"><select id="kwfr" aria-label="Звідки"><option value="c">з «місто»</option><option value="g">з «генератор»</option></select><select id="kwto" aria-label="Куди"><option value="g">у «генератор»</option><option value="c">у «місто»</option><option value="">списати (зайве)</option></select></div>
<div class="two" style="margin-top:8px"><input id="kwv" type="number" step="0.01" min="0" placeholder="кВт" aria-label="кВт"><button class="btn" id="kwgo">Застосувати</button></div><p id="m-kw" class="err"></p>
<div style="margin-top:14px;border-top:1px solid var(--line);padding-top:12px"><b>Показання лічильника квартири</b><p class="cap" style="margin:4px 0 8px">Введіть, що зараз на лічильнику (квартира — у полі вище). Далі додаток додаватиме кВт за датчиком.</p><div class="two"><input id="m0c" type="number" step="0.01" min="0" inputmode="decimal" placeholder="Місто · день (T1)" aria-label="Місто день T1"><input id="m0n" type="number" step="0.01" min="0" inputmode="decimal" placeholder="Місто · ніч (T2)" aria-label="Місто ніч T2"></div><input id="m0g" type="number" step="0.01" min="0" inputmode="decimal" placeholder="Генератор, кВт" aria-label="Генератор" style="margin-top:8px;width:100%;box-sizing:border-box"><button class="btn" id="m0go" style="margin-top:8px;width:100%">Зберегти показання</button><p id="m-m0" class="err"></p></div></section>
<section class="c"><div class="ch">15. Журнал входів</div><div id="logbox"><p class="cap">Завантаження…</p></div></section>`;
  $('out').onclick = async e => { e.preventDefault(); await post('/api/logout'); info = null; render(); };
  $('pdf').onchange = onPdf;
  if ($('autogo')) $('autogo').onclick = async () => { try { await post('/api/admin/autosched'); } catch (e) {} await refresh(); };
  $('schgo').onclick = async () => { try { const r = await post('/api/admin/schedule', { text: $('sch').value }); say('sch', 'Збережено днів: ' + Object.keys(r.days).length + ', група ' + r.group); await refresh(); } catch (e) { say('sch', e.message, 1); } };
  const pins = reset => async () => {
    if (reset && !confirm('Старі PIN-коди перестануть працювати. Продовжити?')) return;
    try {
      const r = await post('/api/admin/pins', { reset }), ks = Object.keys(r.pins);
      $('pins').innerHTML = ks.length ? `<table class="t"><tr><th>Квартира</th><th>PIN</th></tr>${ks.map(k => `<tr><td>${esc(k)}</td><td><b>${esc(r.pins[k])}</b></td></tr>`).join('')}</table>` : '';
      if (ks.length) $('pins').insertAdjacentHTML('beforeend', '<div class="stack noprint" style="margin-top:8px"><button class="btn" id="pprint">Друк</button><button class="btn alt" id="pcopy">Скопіювати списком</button></div>');
      if (ks.length) { $('pprint').onclick = () => { document.body.classList.add('pp'); window.print(); setTimeout(() => document.body.classList.remove('pp'), 800); }; $('pcopy').onclick = async () => { try { await navigator.clipboard.writeText(ks.map(k => k + '\t' + r.pins[k]).join('\n')); say('pin', 'Скопійовано'); } catch (_) { say('pin', 'Не вдалося скопіювати', 1); } }; }
      if (!ks.length) say('pin', 'Нових кодів немає: усі квартири вже мають PIN'); if ($('pindet').open) pinShow();
    } catch (e) { say('pin', e.message, 1); }
  };
  $('edopen').onclick = openEd;
  loadSum(); loadLogs();
  $('psend').onclick = async () => { const b = $('pb').value.trim(); if (!b) { $('pmsg').textContent = 'Введіть текст'; return; } if (!confirm('Надіслати всім підписаним?')) return; try { const r = await post('/api/admin/push', { title: $('pt').value, body: b }); $('pmsg').textContent = 'Надіслано: ' + r.sent + ' з ' + r.subs + ' пристроїв'; $('pb').value = ''; } catch (e) { $('pmsg').textContent = 'Помилка: ' + (e.message || e); } };
  const ownSay = t => { $('ownm').textContent = t; };
  const b64 = s => { const p = '='.repeat((4 - s.length % 4) % 4), q = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(q, c => c.charCodeAt(0)); };
  $('own1').onclick = async () => { try { if (!('serviceWorker' in navigator) || !('PushManager' in window)) return ownSay('Тут сповіщення недоступні. На iPhone відкрийте адмінку з іконки «Світло Комфорт» на екрані «Додому».'); if (await Notification.requestPermission() !== 'granted') return ownSay('Дозвіл не надано'); const reg = await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; const key = (await (await fetch('/api/push/key')).json()).key; const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) }); const r = await post('/api/admin/owner', { sub: sub.toJSON() }); ownSay('Увімкнено. Пристроїв власника: ' + r.owners); } catch (e) { ownSay('Помилка: ' + (e.message || e)); } };
  $('own0').onclick = async () => { try { const reg = await navigator.serviceWorker.getRegistration(), sub = reg && await reg.pushManager.getSubscription(); if (sub) await post('/api/admin/owner', { sub: sub.toJSON(), on: false }); ownSay('Вимкнено'); } catch (e) { ownSay('Помилка: ' + (e.message || e)); } };
  $('own2').onclick = async () => { try { const r = await post('/api/admin/owner-test'); ownSay(r.sent ? 'Надіслано' : 'Немає пристроїв власника'); } catch (e) { ownSay('Помилка: ' + (e.message || e)); } };
  const MNA = ['Січень','Лютий','Березень','Квітень','Травень','Червень','Липень','Серпень','Вересень','Жовтень','Листопад','Грудень'], mkL = k => MNA[+k.slice(5) - 1] + ' ' + k.slice(0, 4), d1 = k => '1.' + k.slice(5) + '.' + k.slice(0, 4), nx = k => { const [y, m] = k.split('-').map(Number); return m === 12 ? (y + 1) + '-01' : y + '-' + String(m + 1).padStart(2, '0'); };
  const n1 = v => (Math.round(v * 10) / 10).toLocaleString('uk-UA');
  const mlLoad = async mk => { try { const r = await api('/api/admin/monthly' + (mk ? '?m=' + mk : ''));
    $('mlsel').innerHTML = (r.months.length ? r.months : [r.mk]).map(k => `<option value="${k}"${k === r.mk ? ' selected' : ''}>${mkL(k)}</option>`).join('');
    const ok = r.rows.filter(x => !x.none), G = ok.reduce((t, x) => t + x.g, 0), C = ok.reduce((t, x) => t + x.c, 0);
    const txt = ok.map(x => `${x.a}\t${n1(x.gs)}\t${n1(x.ge)}\t${n1(x.g)}`).join('\n');
    $('mlbox').innerHTML = !ok.length ? '<p class="cap">За цей місяць даних з датчиків ще немає.</p>' : `<div class="cap" style="margin-bottom:6px">${d1(r.mk)} → ${d1(nx(r.mk))} · генератор разом <b>${n1(G)} кВт</b> · місто ${n1(C)} кВт · квартир з даними ${ok.length} з ${r.rows.length}</div><div style="overflow-x:auto"><table class="t"><tr><th>Кв.</th><th>На ${d1(r.mk)}</th><th>На ${d1(nx(r.mk))}</th><th>Генератор, кВт</th><th>Місто, кВт</th></tr>${r.rows.map(x => x.none ? `<tr><td>${esc(x.a)}</td><td colspan="4" class="cap">немає даних</td></tr>` : `<tr><td>${esc(x.a)}</td><td>${n1(x.gs)}</td><td>${n1(x.ge)}</td><td><b>${n1(x.g)}</b></td><td>${n1(x.c)}</td></tr>`).join('')}</table></div><div class="two" style="margin-top:8px"><button class="btn alt" onclick="window.print()">Друк</button><button class="btn alt" id="mlcp">Скопіювати</button></div>`;
    const cp = $('mlcp'); if (cp) cp.onclick = async () => { try { await navigator.clipboard.writeText('Кв.\tНа початок\tНа кінець\tГенератор, кВт\n' + txt); cp.textContent = 'Скопійовано'; } catch (_) { cp.textContent = 'Не вдалося'; } };
  } catch (e) { $('mlbox').innerHTML = '<p class="err">' + esc(e.message) + '</p>'; } };
  $('mlsel').onchange = () => mlLoad($('mlsel').value); mlLoad();
  const NMM = { city: 'місто', gen: 'генератор', off: 'немає світла', unknown: 'невідомо' }, hmA = t => new Date(t).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Kyiv' });
  const fmShow = r => { $('fmst').innerHTML = r.forced ? `<span style="display:inline-block;background:#C42F27;color:#fff;border-radius:10px;padding:6px 10px;font-weight:700">Ручний режим: ${NMM[r.forced.m]} до ${hmA(r.forced.until)}</span> <span class="cap">за датчиками було б: ${NMM[r.auto] || '—'}</span>` : `Зараз: <b>${NMM[r.mode] || r.mode}</b> (автоматично)`; };
  const fmLoad = async () => { try { const r = await api('/api/admin/mode'); fmShow(r); } catch (e) { say('fm', e.message, 1); } };
  const fmSet = m => async () => { if (m !== 'auto' && !confirm(`Встановити режим «${NMM[m]}» вручну на ${$('fmmin').selectedOptions[0].text}? Від цього залежить облік кВт.`)) return; try { await post('/api/admin/mode', { m, min: +$('fmmin').value }); fmLoad(); } catch (e) { say('fm', e.message, 1); } };
  $('fmcity').onclick = fmSet('city'); $('fmgen').onclick = fmSet('gen'); $('fmauto').onclick = fmSet('auto'); fmLoad(); setInterval(fmLoad, 30000);
  // розділ 11 оновлюється сам кожні 5 с (без перемальовування сторінки)
  setInterval(async () => { if (!$('mqid')) return; try { const m = (await api('/api/admin/info')).mqtt; if (!m) return;
    for (const d of m.devs) { const el = $('mqts-' + d.id); if (el) el.textContent = d.ts ? 'дані ' + new Date(d.ts).toLocaleTimeString('uk-UA') + ' · ' + Math.max(0, Math.round((Date.now() - d.ts) / 1000)) + ' с тому' : 'даних ще не було'; }
    const pl = $('mqlast'); if (pl && m.lastBy) pl.textContent = m.lastBy.map(t => t.id + ' · ' + new Date(t.ts).toLocaleTimeString('uk-UA') + '\n' + t.topic + ' = ' + t.payload).join('\n\n'); } catch (_) {} }, 5000);
  $('kwd').value = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Kyiv' });
  const kwShow = r => { $('kwbox').innerHTML = `<b>${esc(r.a)} · ${esc(r.date)}</b>: місто <b>${r.day.c.toFixed(2)}</b> кВт, генератор <b>${r.day.g.toFixed(2)}</b> кВт${r.est && r.est.n ? `<br>За потужністю (зразки щохвилини${r.est.sensors > 1 ? ', увесь будинок — ' + r.est.sensors + ' датчики' : ''}): місто <b>≈ ${r.est.c.toFixed(2)}</b>, генератор <b>≈ ${r.est.g.toFixed(2)}</b> кВт` : ''}<br>Лічильник датчика зараз: <b>${r.meter == null ? '—' : r.meter.toFixed(2)}</b> кВт (від установки датчика; реальне за період = різниця показань)${r.glitch.length ? '<br>Відкинуті стрибки: ' + r.glitch.map(g => new Date(g.ts).toLocaleTimeString('uk-UA') + ' +' + g.delta).join(', ') : ''}`; };
  $('kwshow').onclick = async () => { try { kwShow(await api('/api/admin/kwh?a=' + encodeURIComponent($('kwa').value.trim()) + '&date=' + $('kwd').value)); } catch (e) { say('kw', e.message, 1); } };
  { const upd = () => { const d = +$('ctd').value.replace(',', '.'), k = +$('ctk').value.replace(',', '.'); $('ctn').innerHTML = d > 0 && k > 0 ? 'Вночі виходить <b>' + (d * k).toFixed(2).replace('.', ',') + ' грн/кВт</b>' : ''; }; ['ctd', 'ctk'].forEach(id => $(id).oninput = upd); upd();
    $('ctgo').onclick = async () => { try { const r = await post('/api/admin/ctar', { day: +$('ctd').value.replace(',', '.'), k: +$('ctk').value.replace(',', '.'), from: parseInt($('ctf').value, 10), to: parseInt($('ctt').value, 10) }); say('ct', 'Збережено: день ' + r.ctar.day + ', ніч ' + (r.ctar.day * r.ctar.k).toFixed(2) + ' грн/кВт, ніч ' + r.ctar.from + ':00–' + r.ctar.to + ':00'); } catch (e) { say('ct', e.message, 1); } }; }
  { const HM = m => (m < 0 ? '−' : '') + Math.floor(Math.abs(m) / 60) + ' год ' + String(Math.round(Math.abs(m) % 60)).padStart(2, '0') + ' хв';
    const show = (sv, gm) => { const box = $('svcv'); if (!box) return; $('sve').value = sv.every; if (sv.last != null && $('svh').value === '') { $('svh').value = Math.floor(sv.last); $('svm').value = Math.round(sv.last % 1 * 60); }
      if (sv.last == null) { box.innerHTML = '<p class="cap">Внесіть, на скількох моточасах було останнє ТО.</p>'; return; }
      if (!gm) { box.innerHTML = '<p class="cap">Спершу внесіть моточаси генератора (розділ 9).</p>'; return; }
      const now = gm.min != null ? gm.min : gm.cur * 60, nx = (sv.last + sv.every) * 60, left = nx - now, col = left <= 0 ? '#C42F27' : left <= 20 * 60 ? '#D9822B' : '#1E9E63';
      box.innerHTML = '<div style="font-size:22px;font-weight:700;color:' + col + '">' + (left <= 0 ? 'ТО прострочене на ' + HM(-left) : 'До ТО: ' + HM(left)) + '</div><div style="font-size:17px;font-weight:700;margin-top:6px">Наступне ТО на ' + HM(nx) + '</div><p class="cap" style="margin:4px 0 0">Останнє ТО на ' + HM(sv.last * 60) + ' · зараз ' + HM(now) + '</p>'; };
    show(info.svc || { every: 220, last: null }, info.genMeter);
    $('svgo').onclick = async () => { const h = $('svh').value.trim(), mm = $('svm').value.trim() === '' ? 0 : parseInt($('svm').value, 10), e = +$('sve').value; if (h === '' ) return say('sv', 'Введіть години останнього ТО', 1); if (!(mm >= 0 && mm <= 59)) return say('sv', 'Хвилини — від 0 до 59', 1);
      try { const r = await post('/api/admin/svc', { every: e, last: parseInt(h, 10) + mm / 60 }); show(r.svc, r.genMeter); say('sv', 'Збережено'); } catch (er) { say('sv', er.message, 1); } }; }
  $('m0go').onclick = async () => { const a = $('kwa').value.trim(), num = id => { const v = $(id).value.trim(); return v === '' ? null : +v.replace(',', '.'); }, c = num('m0c'), n = num('m0n'), g = num('m0g'); if (!a) return say('m0', 'Вкажіть квартиру у полі вище', 1); if (c == null && n == null && g == null) return say('m0', 'Введіть хоча б одне показання', 1); try { const r = await post('/api/admin/meter0', { a, cityD: c, cityN: n, gen: g }); say('m0', 'Збережено: день ' + r.cityD.toFixed(2) + ', ніч ' + r.cityN.toFixed(2) + ', генератор ' + r.gen.toFixed(2) + ' кВт'); } catch (e) { say('m0', e.message, 1); } };
  $('kwgo').onclick = async () => { const v = +$('kwv').value, to = $('kwto').value; if (!(v > 0)) return say('kw', 'Вкажіть кВт', 1); if (!confirm(`${to ? 'Перенести' : 'Списати'} ${v} кВт для ${$('kwa').value} за ${$('kwd').value}?`)) return;
    try { kwShow(await post('/api/admin/kwh', { a: $('kwa').value.trim(), date: $('kwd').value, from: $('kwfr').value, to, v })); $('kwv').value = ''; say('kw', 'Готово'); } catch (e) { say('kw', e.message, 1); } };
  $('mqgo').onclick = async () => { try { await post('/api/admin/mqtt-dev', { id: $('mqid').value, role: $('mqrole').value, apt: $('mqapt').value }); await refresh(); say('mq', 'Додано'); } catch (e) { say('mq', e.message, 1); } };
  document.querySelectorAll('[data-mq-del]').forEach(b => b.onclick = async () => { if (!confirm('Видалити пристрій ' + b.dataset.mqDel + '?')) return; await post('/api/admin/mqtt-dev', { id: b.dataset.mqDel, del: true }); await refresh(); });
  document.querySelectorAll('[data-mq-fill]').forEach(b => b.onclick = () => { $('mqid').value = b.dataset.mqFill; $('mqapt').focus(); });
  $('fugo').onclick = async () => { const u = parseFloat(String($('fuu').value).replace(',', '.')) || 0; try { await post('/api/admin/refuel', { used: u }); await refresh(); say('fu', 'Відлік почато'); } catch (e) { say('fu', e.message, 1); } };
  if ($('fucl')) $('fucl').onclick = async () => { try { await post('/api/admin/refuel', { clear: true }); await refresh(); } catch (e) { say('fu', e.message, 1); } };
  $('fusv').onclick = async () => { try { await post('/api/admin/refuel', { cfg: { tank: parseFloat($('fut').value), warn: parseFloat($('fuw').value), apts: $('fua').value } }); await refresh(); say('fu2', 'Збережено'); } catch (e) { say('fu2', e.message, 1); } };
  $('gmgo').onclick = async () => { const h = parseInt($('gmv').value, 10), mm = $('gmm').value === '' ? 0 : parseInt($('gmm').value, 10); if (!Number.isFinite(h) || h < 0) return say('gm', 'Введіть години', 1); if (!Number.isFinite(mm) || mm < 0 || mm > 59) return say('gm', 'Хвилини — від 0 до 59', 1); const v = h + mm / 60; try { await post('/api/admin/genmeter', { v }); await refresh(); say('gm', 'Збережено: ' + h + ' год ' + String(mm).padStart(2, '0') + ' хв'); } catch (e) { say('gm', e.message, 1); } };
  $('aptadd').onclick = () => aptOp(false); $('aptdel').onclick = () => aptOp(true);
  const ngSet = async (a, on) => { try { await post('/api/admin/nogen', { a, on }); await refresh(); } catch (e) { say('ng', e.message, 1); } };
  $('ngadd').onclick = () => { const a = $('ngn').value.trim(); if (a) ngSet(a, true); };
  document.querySelectorAll('[data-ng]').forEach(b => b.onclick = () => { if (confirm('Повернути квартиру ' + b.dataset.ng + ' до звичайного вигляду (з генератором)?')) ngSet(b.dataset.ng, false); });
  $('restgo').onclick = async () => {
    const f = $('rest').files[0]; if (!f) return say('rest', 'Оберіть файл копії', 1);
    if (!confirm('Усі поточні дані буде замінено даними з файлу. Продовжити?')) return;
    try { const r = await api('/api/admin/restore', { method: 'POST', headers: { 'content-type': 'application/json' }, body: await f.text() }); await refresh(); say('rest', 'Відновлено: квартир ' + r.apts + ', місяців ' + r.months); } catch (e) { say('rest', e.message, 1); }
  };
  const pinShow = async () => { try { const r = await post('/api/admin/pins', { show: true }), ks = Object.keys(r.all), miss = ks.filter(k => !r.all[k]).length;
    $('pinlist').innerHTML = `<table class="t"><tr><th>Квартира</th><th>PIN</th></tr>${ks.map(k => `<tr><td>${esc(k)}</td><td>${r.all[k] ? '<b>' + esc(r.all[k]) + '</b>' : '<span class="cap">' + (r.all[k] === undefined ? 'не видано' : 'видано раніше, не відновити') + '</span>'}</td></tr>`).join('')}</table>${miss ? '<p class="cap">Для квартир без коду натисніть «Видати коди…» (нові) або «Перегенерувати» (змінить усі коди).</p>' : ''}<button class="btn alt" onclick="window.print()">Друк</button>`; } catch (e) { say('pin', e.message, 1); } };
  $('pindet').addEventListener('toggle', () => { if ($('pindet').open) pinShow(); else $('pinlist').innerHTML = ''; });
  $('pinnew').onclick = pins(false); $('pinall').onclick = pins(true);
  if (pending) showPrev();
}

async function loadSum() {
  const b = $('sumbox'); if (!b) return;
  try {
    const r = await api('/api/admin/summary');
    if (r.none) { b.innerHTML = '<p class="cap">Ще немає завантажених місяців.</p>'; return; }
    const bad = r.list.filter(x => x.st !== 'ok'), T = { debt: 'мінус', low: 'низький' };
    b.innerHTML = `<div class="row"><span>Документ</span><b>${esc(r.title)}${r.bal ? ' (баланси)' : ''}</b></div><div class="row"><span>Квартир у мінусі</span><b class="${r.nDebt ? 'up' : ''}">${r.nDebt}</b></div><div class="row"><span>Загальний борг</span><b class="${r.debt ? 'up' : ''}">${nf(r.debt)} грн</b></div><div class="row"><span>Низький баланс (менше половини місячного)</span><b>${r.nLow}</b></div><div class="row"><span>Сума всіх балансів</span><b>${nf(r.sum)} грн</b></div>
${bad.length ? `<table class="t" style="margin-top:8px"><tr><th>Кв.</th><th>Баланс, грн</th><th>Місячний</th><th></th></tr>${bad.map(x => `<tr><td><b>${esc(x.a)}</b></td><td class="${x.st === 'debt' ? 'up' : ''}">${nf(x.bal)}</td><td>${nf(x.chg)}</td><td>${T[x.st]}</td></tr>`).join('')}</table>` : '<p class="okt">Мінусових і низьких балансів немає.</p>'}`;
  } catch (e) { b.innerHTML = '<p class="err">' + esc(e.message) + '</p>'; }
}
async function loadLogs() {
  const b = $('logbox'); if (!b) return;
  try {
    const r = await api('/api/admin/logins');
    b.innerHTML = r.list.length ? `<table class="t"><tr><th>Час</th><th>Хто</th><th>IP</th><th></th></tr>${r.list.slice(0, 40).map(x => `<tr><td>${new Date(x.ts).toLocaleString('uk-UA', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Kyiv' })}</td><td>${x.k === 'adm' ? 'адмін' : 'кв. ' + esc(x.a)}</td><td>${esc(x.ip)}</td><td class="${x.ok ? '' : 'up'}">${x.ok ? 'вхід' : 'помилка'}</td></tr>`).join('')}</table>` : '<p class="cap">Входів ще не було.</p>';
  } catch (e) { b.innerHTML = '<p class="err">' + esc(e.message) + '</p>'; }
}
async function aptOp(del) {
  const a = $('aptn').value.trim(); if (!a) return say('apt', 'Введіть номер квартири', 1);
  if (del && !confirm('Видалити квартиру ' + a + '?')) return;
  try { await post('/api/admin/apt', { a, del }); $('aptn').value = ''; await refresh(); say('apt', del ? 'Видалено: ' + a : 'Додано: ' + a); } catch (e) { say('apt', e.message, 1); }
}
async function onPdf(e) {
  const f = e.target.files[0]; if (!f) return; say('pdf', 'Читаю…'); $('m-pdf').className = 'okt';
  try { pending = await api('/api/admin/pdf', { method: 'POST', headers: { 'content-type': 'application/pdf' }, body: f }); say('pdf', ''); showPrev(); }
  catch (er) { pending = null; $('prev').innerHTML = ''; say('pdf', er.message, 1); }
}
function showPrev() {
  const { doc, problems } = pending, t = doc.tot;
  $('prev').innerHTML = `<div class="stack"><div class="row" style="border:0"><b>${esc(doc.title)}</b><span class="cap">${doc.apts.length} рядків</span></div>
<div class="row"><span>Моточаси</span><b>${nf(doc.moto)} год</b></div><div class="row"><span>Паливо</span><b>${nf(doc.fuelL)} л · ${doc.price} грн/л</b></div><div class="row"><span>Вартість палива</span><b>${nf(doc.fuelCost)} грн</b></div>
<div class="row"><span>Вартість 1 кВт (тариф), грн</span><b>${doc.final}</b></div><div class="row"><span>Разом спожито</span><b>${nf(t.c)} кВт</b></div><div class="row"><span>Разом до сплати</span><b>${nf(t.t)} грн</b></div><div class="row"><span>Залишок усього</span><b>${nf(t.r)} грн</b></div>
${doc.bal ? '<p class="cap">Це документ лише з балансами та показаннями: жильці побачать свій баланс без розрахунку за місяць.</p>' : ''}${problems.length ? `<p class="err">Знайдено розбіжності (${problems.length}). Перевірте PDF:</p><ul class="pb">${problems.slice(0, 8).map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : '<p class="okt">Перевірка пройдена: суми по рядках збігаються з підсумками.</p>'}
<button class="btn" id="save">${problems.length ? 'Все одно записати' : 'Підтвердити й записати'}</button></div>`;
  $('save').onclick = async () => { try { const r = await post('/api/admin/month', doc); pending = null; $('prev').innerHTML = ''; say('pdf', `Записано: ${doc.title}, квартир: ${r.apts}`); await refresh(); say('pdf', `Записано: ${doc.title}, квартир: ${r.apts}`); } catch (er) { say('pdf', er.message, 1); } };
}
// ---------- ручне редагування місяця ----------
let ed = null;
const MF = [['moto', 'Моточаси, год'], ['fuelL', 'Паливо, л'], ['price', 'Ціна палива, грн/л'], ['fuelCost', 'Вартість палива, грн'], ['start', 'Початкова, грн/кВт'], ['idle', 'Холостий хід, грн/кВт'], ['final', 'Кінцева, грн/кВт'], ['idleApt', 'Холостий хід на квартиру, грн'], ['otherAll', 'Інші витрати, всього, грн'], ['otherApt', 'Інші витрати на квартиру, грн']];
const IS = 'font:inherit;color:inherit;width:100%;min-width:64px;min-height:36px;border:1px solid var(--bd);border-radius:8px;background:var(--card);padding:4px 6px;box-sizing:border-box';
function calcRow(x) { x.c = x.e - x.s; x.t = x.m + x.o; x.r = x.b - x.t; }
function calcTot() { const t = { s: 0, b: 0, e: 0, c: 0, m: 0, o: 0, t: 0, r: 0 }; for (const x of ed.apts) if (x.f !== 'off') for (const k in t) t[k] += x[k]; ed.tot = t; }
async function openEd() {
  const id = $('edm').value; if (!id) return;
  try { ed = await api('/api/admin/month?id=' + encodeURIComponent(id)); say('ed', ''); showEd(); } catch (e) { say('ed', e.message, 1); }
}
function showEd() {
  const num = (k, v, st) => `<input type="number" step="any" inputmode="decimal" data-k="${k}" value="${v}" style="${IS}${st || ''}">`;
  $('edbox').innerHTML = `<div class="stack"><b>${esc(ed.title || ed.id)}</b>
${MF.map(([k, l]) => `<label class="row" style="gap:8px;align-items:center"><span style="flex:1">${l}</span><span style="width:130px">${num('M.' + k, ed[k] ?? 0)}</span></label>`).join('')}
<div style="overflow-x:auto"><table class="t" id="edt" style="min-width:760px"><tr><th>Кв.</th><th>На початок, кВт</th><th>Баланс, грн</th><th>На кінець, кВт</th><th>Спожито</th><th>За місяць, грн</th><th>Інші, грн</th><th>Всього</th><th>Залишок</th><th>Статус</th></tr>
${ed.apts.map((x, i) => `<tr data-i="${i}"><td><b>${esc(x.a)}</b></td><td>${num('s', x.s)}</td><td>${num('b', x.b)}</td><td>${num('e', x.e)}</td><td class="c">${nf(x.c)}</td><td>${num('m', x.m)}</td><td>${num('o', x.o)}</td><td class="t">${nf(x.t)}</td><td class="r">${nf(x.r)}</td><td><select data-k="f" style="${IS}"><option value=""${x.f === '' ? ' selected' : ''}>—</option><option value="A"${x.f === 'A' ? ' selected' : ''}>А</option><option value="off"${x.f === 'off' ? ' selected' : ''}>відкл.</option></select></td></tr>`).join('')}
<tr id="edtot"></tr></table></div>
<p class="cap">Квартири зі статусом «відкл.» не входять до підсумків. Додавати чи видаляти квартири тут не можна, для цього завантажте PDF.</p>
<button class="btn" id="edsave">Зберегти зміни</button></div>`;
  paintTot();
  $('edbox').oninput = $('edbox').onchange = e => {
    const el = e.target, k = el.dataset.k; if (!k) return;
    if (k.startsWith('M.')) { ed[k.slice(2)] = parseFloat(el.value) || 0; return; }
    const x = ed.apts[+el.closest('tr').dataset.i]; x[k] = k === 'f' ? el.value : (parseFloat(el.value) || 0);
    calcRow(x); const tr = el.closest('tr'); tr.querySelector('.c').textContent = nf(x.c); tr.querySelector('.t').textContent = nf(x.t); tr.querySelector('.r').textContent = nf(x.r); paintTot();
  };
  $('edsave').onclick = async () => {
    for (const x of ed.apts) calcRow(x); calcTot();
    try { const r = await post('/api/admin/month', ed); say('ed', 'Збережено: ' + (ed.title || ed.id) + ', квартир: ' + r.apts); await refresh(); say('ed', 'Збережено: ' + (ed.title || ed.id)); } catch (e) { say('ed', e.message, 1); }
  };
}
function paintTot() { calcTot(); const t = ed.tot; $('edtot').innerHTML = `<td><b>Разом</b></td><td>${nf(t.s)}</td><td>${nf(t.b)}</td><td>${nf(t.e)}</td><td>${nf(t.c)}</td><td>${nf(t.m)}</td><td>${nf(t.o)}</td><td>${nf(t.t)}</td><td>${nf(t.r)}</td><td></td>`; }
refresh();
