// GET gives the app the public key. POST is only for the database, which proves itself with the x-hook header.
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'apikey, authorization, content-type', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

async function conf() {
  const read = async () => { const { data, error } = await db.from('push_conf').select('pub,priv,hook').single(); if (error) throw error; return data; };
  let c = await read();
  if (!c.pub) {
    const k = webpush.generateVAPIDKeys();
    await db.from('push_conf').update({ pub: k.publicKey, priv: k.privateKey }).eq('id', true).is('pub', null);
    c = await read();
  }
  return c;
}

const day = (d: string) => {
  const iso = (n: number) => new Date(Date.now() + 3 * 36e5 + n * 864e5).toISOString().slice(0, 10);
  if (d === iso(0)) return 'اليوم';
  if (d === iso(1)) return 'غدًا';
  return new Date(d + 'T12:00:00Z').toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { weekday: 'long', timeZone: 'UTC' });
};
const time = (t: string) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'صباحًا' : h === 12 ? 'ظهرًا' : 'مساءً'}`; };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  try {
    const c = await conf();
    if (req.method === 'GET') return json({ key: c.pub });
    if (req.method !== 'POST' || req.headers.get('x-hook') !== c.hook) return json({ error: 'no' }, 401);
    const b = await req.json();
    const name = String(b.name || '').slice(0, 60);
    const msg = b.kind === 'new' ? { title: 'حجز جديد', body: `${name}، ${day(b.d)} الساعة ${time(b.t)}` }
      : b.kind === 'off' ? { title: 'تم إلغاء موعد', body: `${name}، ${day(b.d)} الساعة ${time(b.t)}. أصبح الوقت متاحًا للحجز.` }
      : b.kind === 'move' ? { title: 'تغيّر وقت موعد', body: `${name}، من ${b.od === b.d ? '' : day(b.od) + ' '}${time(b.ot)} إلى ${day(b.d)} ${time(b.t)}` }
      : b.kind === 'late' ? { title: `${name} سيتأخر`, body: `سيتأخر ${Number(b.min)} ${Number(b.min) < 11 ? 'دقائق' : 'دقيقة'} عن موعد ${time(b.t)}` }
      : b.kind === 'wait' ? { title: 'قائمة الانتظار', body: `${name} ينتظر وقتًا ${day(b.d)}` }
      : b.kind === 'gap' ? { title: 'فرغ وقت ينتظره أحد', body: `${day(b.d)} الساعة ${time(b.t)}. افتح قائمة الانتظار في الحجوزات.` }
      : { title: 'الإشعارات مفعّلة', body: 'يصلك هنا كل حجز جديد أو إلغاء أو تغيير.' };
    const { data: subs, error } = await db.from('push_subs').select('id,endpoint,p256dh,auth').eq('shop_id', b.shop);
    if (error) throw error;
    const out = await Promise.all((subs || []).map(async (s) => {
      try {
        const r = webpush.generateRequestDetails({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg),
          { TTL: 43200, urgency: 'high', vapidDetails: { subject: 'https://ustavu.netlify.app', publicKey: c.pub, privateKey: c.priv } });
        const headers = { ...r.headers } as Record<string, string>; delete headers['Content-Length'];
        const q = await fetch(r.endpoint, { method: 'POST', headers, body: r.body });
        if (q.status === 404 || q.status === 410) await db.from('push_subs').delete().eq('id', s.id);
        else if (!q.ok) console.error('push refused', q.status, (await q.text()).slice(0, 200));
        return q.status;
      } catch (e) { console.error('push failed', String(e)); return 0; }
    }));
    return json({ sent: out });
  } catch (e) { console.error(String(e)); return json({ error: 'server' }, 500); }
});
