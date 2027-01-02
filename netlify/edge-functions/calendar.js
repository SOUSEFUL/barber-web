// Gives the phone a calendar event for a booking. The link carries the shop and the time only, nothing about the customer.
const API = 'https://vobppjsfwcrtxrqjiqir.supabase.co';
const KEY = 'sb_publishable_mtZmhQ2n1NIz2NdVMZh_QA_SHsmJ15I';
const text = s => String(s).replace(/[\\;,]/g, c => '\\' + c).replace(/\r?\n/g, '\\n');
// Lines longer than 75 bytes are folded, and never in the middle of an Arabic letter.
const fold = l => { let out = '', n = 0; for (const c of l) { const k = new TextEncoder().encode(c).length; if (n + k > 73) { out += '\r\n '; n = 1; } out += c; n += k; } return out; };
const stamp = d => d.toISOString().replace(/[-:]|\.\d{3}/g, '');

export default async request => {
  const p = new URL(request.url).searchParams, s = p.get('s') || '', d = p.get('d') || '', t = p.get('t') || '', m = +p.get('m');
  if (!/^[a-z0-9-]{3,30}$/.test(s) || !/^\d{4}-\d\d-\d\d$/.test(d) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(t) || ![15, 30, 45, 60, 120, 180].includes(m)) return new Response('Bad request', { status: 400 });
  const start = new Date(`${d}T${t}:00+03:00`);
  if (isNaN(start)) return new Response('Bad request', { status: 400 });
  let shop = null;
  try {
    const r = await fetch(API + '/rest/v1/rpc/shop_info', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_slug: s }), signal: AbortSignal.timeout(4000) });
    shop = r.ok ? await r.json() : null;
  } catch { /* the event is still useful without the name */ }
  const who = [shop?.barber, shop?.name].filter(Boolean).join('، ');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Ustavu//AR', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:${s}-${stamp(start)}@ustavu`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(new Date(+start + m * 6e4))}`,
    'SUMMARY:' + text(who ? 'موعدك عند ' + who : 'موعد الحلاق'), ...(shop?.name ? ['LOCATION:' + text(shop.name)] : []), ...(shop?.map ? ['URL:' + shop.map.replace(/\s/g, '')] : []),
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + text('موعدك بعد ساعة'), 'TRIGGER:-PT1H', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'];
  return new Response(lines.map(fold).join('\r\n') + '\r\n', { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="ustavu.ics"', 'Cache-Control': 'no-store' } });
};

export const config = { path: '/api/ics' };
