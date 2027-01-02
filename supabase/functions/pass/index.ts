// The Wallet card. It makes and signs cards, answers Apple's servers, and tells phones when a card changed.
import { createClient } from 'npm:@supabase/supabase-js@2';
import forge from 'npm:node-forge@1.3.1';
import { zipSync, strToU8 } from 'npm:fflate@0.8.2';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const db = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const SITE = 'https://ustavu.netlify.app', UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const plain = (s: string, status: number) => new Response(s, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

let conf: Record<string, string> | null = null;
async function getConf() {
  if (conf) return conf;
  const { data, error } = await db.from('wallet_conf').select('*').single(); if (error) throw error;
  return conf = data as Record<string, string>;
}
const art: Record<string, Uint8Array> = {};
async function image(url: string) {
  if (art[url]) return art[url];
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(5000) }); if (!r.ok) return null;
    const b = new Uint8Array(await r.arrayBuffer()); if (b[0] !== 0x89 || b[1] !== 0x50) return null; // PNG only
    if (Object.keys(art).length > 60) for (const k in art) delete art[k];
    return art[url] = b;
  } catch { return null; }
}
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const rgb = (c: string) => `rgb(${[1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).join(',')})`;
const lum = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255).map((v) => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((a, v, i) => a + v * [.2126, .7152, .0722][i], 0);
const color = (c: unknown, d: string) => /^#[0-9a-f]{6}$/i.test(String(c)) ? String(c) : d;
// deno-lint-ignore no-explicit-any
type Row = any;
// The words our own notices are made of. Longer ones come first. A barber's own words stay as he wrote them.
const EN: [string, string][] = [['لا توجد تنبيهات', 'No notices yet'], ['اشتقنا إليك! حان وقت حلاقتك، احجز من بطاقتك.', 'We miss you! Time for your next haircut. Book from your card.'], ['نعتذر منك، تم إلغاء موعدك:', 'Sorry, we had to cancel your booking:'], ['احجز وقتًا آخر من بطاقتك متى ناسبك.', 'Book another time from your card whenever suits you.'], ['تم تغيير موعدك إلى:', 'Your booking moved to:'], ['تم إلغاء موعدك:', 'Your booking was cancelled:'], ['أُعيد موعدك:', 'Your booking is back on:'], ['نذكّرك بموعدك:', 'Reminder, your booking is:'],
  ['ما فيه تنبيهات', 'No notices yet'], ['وحشتنا! صار وقت حلاقتك، احجز من بطاقتك.', 'We miss you! Time for your next haircut. Book from your card.'], ['المحل اعتذر عن موعدك:', 'The barber cancelled your booking:'], ['نعتذر منك، انلغى موعدك:', 'Sorry, we had to cancel your booking:'], ['احجز وقت ثاني من بطاقتك متى ما ناسبك.', 'Book another time from your card whenever suits you.'], ['تم حجز موعدك:', 'Your booking is confirmed:'], ['تغير موعدك إلى:', 'Your booking moved to:'], ['انلغى موعدك:', 'Your booking was cancelled:'], ['رجع موعدك:', 'Your booking is back on:'], ['نذكرك بموعدك:', 'Reminder, your booking is:'],
  ...DAYS.map((d, i): [string, string] => [d, ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][i]]), ...MONTHS.map((m, i): [string, string] => [m, ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][i]]), ['صباحًا', 'AM'], ['مساءً', 'PM'], ['،', ',']];
const toEn = (t: string) => { const e = EN.reduce((a, [x, y]) => a.replaceAll(x, y), t); return /[\u0621-\u064a]/.test(e) ? t : e; };

async function build(p: Row) {
  const c = await getConf();
  const { data: s, error } = await db.from('shops').select('slug,barber,name,accent,map_url,wallet').eq('id', p.shop_id).single(); if (error) throw error;
  let a: Row = null;
  if (p.appt_id) { const { data } = await db.from('appointments').select('name,day,start,mins,status').eq('id', p.appt_id).maybeSingle(); a = data; }
  const at = a && new Date(`${a.day}T${a.start}+03:00`), on = a && a.status !== 'no' && +at + a.mins * 6e4 > Date.now();
  const w = s.wallet || {}, who = String(w.name || s.barber || s.name || 'Ustavu'), whoEn = String(w.name2 || who);
  // Every text goes in Arabic, with its English next to it for phones in English.
  const words: Record<string, string> = {}, L = (ar: string, en: string) => { words[ar] = en; return ar; };
  const drawn = color(w.abg, '') && color(w.afg, '');
  const bg = drawn ? w.abg : color(w.bg, color(s.accent, '#161513')), fg = drawn ? w.afg : color(w.fg, 1.05 / (lum(bg) + .05) > 4 || 1.05 / (lum(bg) + .05) >= (lum(bg) + .05) / .05 ? '#ffffff' : '#000000');
  const link = `${p.base}/${s.slug}?c=${p.key}`, share = `${p.base}/${s.slug}`;
  const tel = String(w.tel || '').replace(/^0(?=5)/, '+966');
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const z = '\u200b'.repeat(p.n % 4), when = on ? `${DAYS[new Date(a.day + 'T00:00:00Z').getUTCDay()]} ${+a.day.slice(8)} ${MONTHS[+a.day.slice(5, 7) - 1]}، ${+a.start.slice(0, 2) % 12 || 12}:${a.start.slice(3, 5)} ${a.start < '12' ? 'صباحًا' : 'مساءً'}` : 'لا يوجد موعد';
  const note = p.note || 'لا توجد تنبيهات', href = (u: string, t: string) => `<a href="${esc(u)}">${t}</a>`;
  const back: Row[] = [
    { key: 'when', label: L('موعدك', 'Your booking'), value: L(when, on ? toEn(when) : 'No booking') },
    { key: 'note', label: L('آخر تنبيه', 'Last notice'), value: L(note + z, toEn(note) + z), changeMessage: '%@' },
    { key: 'book', label: on ? L('تغيير الموعد أو إلغاؤه', 'Change or cancel') : L('احجز موعدك', 'Book'), value: link, attributedValue: on ? L(href(link, 'افتح موعدك'), href(link, 'Open your booking')) : L(href(link, 'احجز من هنا'), href(link, 'Book here')) },
    ...(s.map_url ? [{ key: 'map', label: L('الموقع', 'Location'), value: s.map_url, attributedValue: L(href(s.map_url, 'الطريق إلى المحل'), href(s.map_url, 'Get directions')) }] : []),
    ...(tel && w.btn === 'call' ? [{ key: 'tel', label: L('اتصال', 'Call'), value: tel }] : []),
    { key: 'share', label: L('أرسله إلى صديقك', 'Send to a friend'), value: share },
  ];
  const actions: Row[] = [{ identifier: 'book', type: 'bookAppointment', url: link }];
  if (w.btn === 'call' && tel) actions.push({ identifier: 'call', type: 'call', url: 'tel:' + tel });
  const place = /[?&]place-id=([^&]+)/.exec(s.map_url || '')?.[1];
  if (w.btn === 'place' && place) actions.push({ identifier: 'place', type: 'place', placeIdentifier: decodeURIComponent(place) });
  const pass: Row = {
    formatVersion: 1, passTypeIdentifier: c.pass_type, teamIdentifier: c.team, serialNumber: p.id, authenticationToken: p.secret,
    webServiceURL: `${URL_}/functions/v1/pass`, organizationName: L(who, whoEn), description: L(`بطاقة ${who}`, `${whoEn} card`),
    backgroundColor: rgb(bg), foregroundColor: rgb(fg), labelColor: rgb(fg),
    footerBackgroundColor: rgb(bg), // a plain foot in the card's color, in place of Apple's blur
    sharingProhibited: true,
    // The name and the small barcode are part of the pictures, so the front has no text fields at all.
    storeCard: { backFields: back },
    featuredActions: actions,
  };
  if (on) { pass.relevantDate = at!.toISOString().replace('.000', ''); pass.relevantDates = [{ date: pass.relevantDate }]; }
  const files: Record<string, Uint8Array> = {};
  const pic = (k: string) => /^[0-9a-f-]{36}\/[0-9a-f]+\.png$/.test(String(w[k] || '')) ? image(`${URL_}/storage/v1/object/public/shop/${w[k]}`) : null;
  const v6 = w.v === 6, [icon, logo, strip, poster, strip2, poster2, dflt] = await Promise.all([pic('aicon'), pic('alogo'), pic('astrip'), v6 ? pic('aposter') : null, v6 ? pic('estrip') : null, v6 ? pic('eposter') : null, image(SITE + '/icon-180.png')]);
  const ic = icon || dflt; if (!ic) throw Error('no icon');
  files['icon.png'] = files['icon@2x.png'] = files['icon@3x.png'] = ic;
  if (logo) files['logo@3x.png'] = files['logo@2x.png'] = files['logo.png'] = logo;
  if (!v6) pass.logoText = who;
  const wide = (b: Uint8Array) => b[18] << 8 | b[19], pics = (dir: string, st: Uint8Array | null, po: Uint8Array | null) => {
    if (st) files[dir + (wide(st) > 1000 ? 'strip@3x.png' : 'strip@2x.png')] = st;
    if (po) files[dir + (wide(po) > 1000 ? 'artwork@3x.png' : 'artwork@2x.png')] = po; // iOS 27 shows this one, the full face
  };
  if (poster) pass.posterGeneric = { backFields: back };
  // A picture outside the language folders would win over the ones inside, so it is one way or the other.
  if (strip2 || poster2) { pics('en.lproj/', strip2, poster2); pics('ar.lproj/', strip, poster); } else pics('', strip, poster);
  const q = (t: string) => '"' + t.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n') + '"', table = (en: boolean) => strToU8(Object.entries(words).map(([k, v]) => `${q(k)} = ${q(en ? v : k)};`).join('\n') + '\n');
  files['en.lproj/pass.strings'] = table(true); files['ar.lproj/pass.strings'] = table(false);
  files['pass.json'] = strToU8(JSON.stringify(pass));
  const man: Record<string, string> = {};
  for (const k in files) man[k] = hex(await crypto.subtle.digest('SHA-1', files[k]));
  const mj = JSON.stringify(man); files['manifest.json'] = strToU8(mj);
  const p7 = forge.pkcs7.createSignedData(); p7.content = forge.util.createBuffer(mj, 'utf8');
  const cert = forge.pki.certificateFromPem(c.cert); p7.addCertificate(cert); p7.addCertificate(forge.pki.certificateFromPem(c.wwdr));
  p7.addSigner({ key: forge.pki.privateKeyFromPem(c.priv), certificate: cert, digestAlgorithm: forge.pki.oids.sha256, authenticatedAttributes: [
    { type: forge.pki.oids.contentType, value: forge.pki.oids.data }, { type: forge.pki.oids.messageDigest }, { type: forge.pki.oids.signingTime, value: new Date() as unknown as string }] });
  p7.sign({ detached: true });
  files['signature'] = Uint8Array.from(forge.asn1.toDer(p7.toAsn1()).getBytes(), (x) => x.charCodeAt(0));
  return new Response(zipSync(files, { level: 0 }), { headers: { 'Content-Type': 'application/vnd.apple.pkpass', 'Content-Disposition': 'inline; filename="ustavu.pkpass"', 'Last-Modified': new Date(p.updated_at).toUTCString(), 'Cache-Control': 'no-store' } });
}

Deno.serve(async (req) => {
  const u = new URL(req.url), path = u.pathname.replace(/^.*?\/pass(?=\/|$)/, '').split('/').filter(Boolean).map(decodeURIComponent);
  try {
    if (req.method === 'GET' && path[0] === 'new') {
      const s = u.searchParams.get('s') || '', key = (u.searchParams.get('c') || '').toLowerCase(), k = (u.searchParams.get('k') || '').toLowerCase(), o = u.searchParams.get('o') || '';
      if (!/^[a-z0-9-]{3,30}$/.test(s) || !UUID.test(key)) return plain('الرابط غير صحيح', 400);
      const { data: shop } = await db.from('shops').select('id').eq('slug', s).maybeSingle(); if (!shop) return plain('لم نجد المحل', 404);
      let { data: p } = await db.from('passes').select('*').eq('key', key).maybeSingle();
      if (p && p.shop_id !== shop.id) return plain('الرابط غير صحيح', 400);
      if (!p) {
        const { count } = await db.from('passes').select('id', { count: 'exact', head: true }).eq('shop_id', shop.id).gt('created_at', new Date(Date.now() - 36e5).toISOString());
        if ((count || 0) >= 60) return plain('يوجد ضغط الآن. حاول بعد قليل.', 429);
        const base = /^https:\/\/deploy-preview-\d+--ustavu\.netlify\.app$/.test(o) ? o : SITE;
        const { data, error } = await db.from('passes').insert({ shop_id: shop.id, key, base }).select('*').single(); if (error) throw error; p = data;
      }
      if (UUID.test(k)) {
        const { data: a } = await db.from('appointments').select('id').eq('token', k).eq('shop_id', shop.id).neq('status', 'no').maybeSingle();
        if (a && a.id !== p.appt_id) { const { data } = await db.from('passes').update({ appt_id: a.id, updated_at: new Date().toISOString() }).eq('id', p.id).select('*').single(); p = data || p; }
      }
      return await build(p);
    }
    if (req.method === 'POST' && path[0] === 'push') {
      const { data: h } = await db.from('push_conf').select('hook').single();
      if (!h || req.headers.get('x-hook') !== h.hook) return plain('no', 401);
      const { id } = await req.json(), c = await getConf();
      const { data: l } = await db.from('pass_devices').select('device,push').eq('pass_id', id);
      // deno-lint-ignore no-explicit-any
      const client = (Deno as any).createHttpClient({ cert: c.cert, key: c.priv, http2: true });
      const out = await Promise.all((l || []).map(async (d) => {
        try {
          const r = await fetch('https://api.push.apple.com/3/device/' + d.push, { method: 'POST', headers: { 'apns-topic': c.pass_type }, body: '{}', client } as RequestInit);
          const t = await r.text(); if (r.status === 410) await db.from('pass_devices').delete().eq('push', d.push); else if (!r.ok) console.error('apns', r.status, t.slice(0, 120));
          return r.status;
        } catch (e) { console.error('apns', String(e)); return 0; }
      }));
      client.close?.();
      return new Response(JSON.stringify({ sent: out }), { headers: { 'Content-Type': 'application/json' } });
    }
    // What Apple's Wallet asks for
    if (path[0] !== 'v1') return plain('not found', 404);
    if (path[1] === 'log') { console.log('wallet', (await req.text()).slice(0, 500)); return new Response(null, { status: 200 }); }
    if (path[1] === 'devices' && path[3] === 'registrations' && !path[5] && req.method === 'GET') {
      const since = Number(u.searchParams.get('passesUpdatedSince')) || 0;
      const { data } = await db.from('pass_devices').select('pass_id,passes(updated_at)').eq('device', path[2]);
      const l = (data || []).map((x: Row) => ({ id: x.pass_id, t: +new Date(x.passes.updated_at) })).filter((x) => x.t > since);
      if (!l.length) return new Response(null, { status: 204 });
      return new Response(JSON.stringify({ lastUpdated: String(Math.max(...l.map((x) => x.t))), serialNumbers: l.map((x) => x.id) }), { headers: { 'Content-Type': 'application/json' } });
    }
    const serial = path[1] === 'passes' ? path[3] : path[1] === 'devices' ? path[5] : '';
    if (!UUID.test(serial || '')) return plain('not found', 404);
    const { data: p } = await db.from('passes').select('*').eq('id', serial).maybeSingle();
    if (!p || req.headers.get('authorization') !== 'ApplePass ' + p.secret) return new Response(null, { status: 401 });
    if (path[1] === 'passes' && req.method === 'GET') {
      const ims = Date.parse(req.headers.get('if-modified-since') || ''); if (ims && Math.floor(+new Date(p.updated_at) / 1000) * 1000 <= ims) return new Response(null, { status: 304 });
      return await build(p);
    }
    if (path[1] === 'devices' && req.method === 'POST') {
      const { pushToken } = await req.json(); if (!/^[0-9a-f]{32,200}$/i.test(pushToken || '') || path[2].length > 200) return new Response(null, { status: 400 });
      const { data: old } = await db.from('pass_devices').select('device').eq('pass_id', serial).eq('device', path[2]).maybeSingle();
      const { error } = await db.from('pass_devices').upsert({ pass_id: serial, device: path[2], push: pushToken }); if (error) throw error;
      return new Response(null, { status: old ? 200 : 201 });
    }
    if (path[1] === 'devices' && req.method === 'DELETE') { await db.from('pass_devices').delete().eq('pass_id', serial).eq('device', path[2]); return new Response(null, { status: 200 }); }
    return plain('not found', 404);
  } catch (e) { console.error(String((e as Error)?.message || e)); return plain('تعذّر تجهيز البطاقة. حاول مرة أخرى.', 500); }
});
