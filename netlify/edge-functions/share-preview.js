// Adds the shop's name and photo to its booking link, so WhatsApp and Instagram show them when the link is sent.
const API = 'https://vobppjsfwcrtxrqjiqir.supabase.co';
const KEY = 'sb_publishable_mtZmhQ2n1NIz2NdVMZh_QA_SHsmJ15I';
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

export default async (request, context) => {
  const url = new URL(request.url);
  const slug = (/^\/([a-z0-9][a-z0-9-]{1,28}[a-z0-9])\/?$/.exec(url.pathname) || [])[1];
  if (!slug || slug === 'book' || request.method !== 'GET') return;
  const page = await context.next();
  if (!(page.headers.get('content-type') || '').includes('text/html')) return page;
  const html = await page.text();
  const headers = new Headers(page.headers);
  headers.delete('content-length');
  headers.delete('etag');
  let out = html;
  try {
    const r = await fetch(API + '/rest/v1/rpc/shop_info', {
      method: 'POST',
      headers: { apikey: KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_slug: slug }),
      signal: AbortSignal.timeout(2500),
    });
    const s = r.ok ? await r.json() : null;
    if (s) {
      const who = [s.barber, s.name].filter(Boolean).join('، ');
      const title = who ? 'احجز عند ' + who : 'احجز موعدك';
      const pic = s.cover || s.logo || (s.gallery || [])[0];
      const image = pic ? API + '/storage/v1/object/public/shop/' + pic : url.origin + '/icon-512.png';
      const tags = [
        ['og:type', 'website'], ['og:title', title], ['og:description', s.bio || 'اختر الوقت اللي يناسبك واحجز موعدك'],
        ['og:url', url.origin + '/' + slug], ['og:image', image],
      ].map(([k, v]) => `<meta property="${k}" content="${esc(v)}">`).join('');
      out = html.replace(/<title>.*?<\/title>/, () => `<title>${esc(title)}</title>${tags}`);
    }
  } catch { /* the page still works without the preview */ }
  return new Response(out, { status: page.status, headers });
};

export const config = { path: '/*', excludedPath: ['/*.png', '/*.webmanifest', '/*.html', '/*.js'] };
