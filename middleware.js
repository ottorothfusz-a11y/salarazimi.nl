// salarazimi.nl · funnel-pagina's met een geüploade versie
// Via app.salarazimi.nl/os/funnels kan het team voor de pagina's hieronder een nieuwe HTML-versie uploaden
// en live zetten. Staat er voor een pagina een live upload in de database, dan tonen we die. Anders, of bij
// een storing, gaat het verzoek gewoon door naar de vaste pagina in deze repo. Andere pagina's raken we niet.
//   ?fv=<id>        testlink van één versie (onraadbaar id, niet in Google)
//   ?fv=origineel   altijd de vaste pagina uit deze repo
export const config = {
  matcher: [
    '/funnel-test',
  ],
};

const SB = 'https://rvmvabwxmwgehwsfxbrt.supabase.co/rest/v1/rpc/';
const KEY = 'sb_publishable_2XVBN_EfweQ2BHokfwVf2w_sShErQGY'; // openbare sleutel, alleen lezen via os_funnel_*
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VERS = 20000; // zo lang (ms) onthouden we welke pagina's een upload live hebben

let stand = null, standOp = 0, standBezig = null;
const paginas = new Map(); // versie-id -> html

const door = () => new Response(null, { headers: { 'x-middleware-next': '1' } });

async function rpc(fn, body, ms) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(SB + fn, {
      method: 'POST', signal: c.signal,
      headers: { apikey: KEY, authorization: 'Bearer ' + KEY, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!r.ok) return undefined;
    return await r.json();
  } catch (e) { return undefined; } finally { clearTimeout(t); }
}

function haalStand(ctx) {
  if (stand && Date.now() - standOp < VERS) return stand;
  if (!standBezig) {
    standBezig = rpc('os_funnel_stand', {}, stand ? 2000 : 2500).then((s) => {
      if (s && typeof s === 'object' && !Array.isArray(s)) { stand = s; standOp = Date.now(); }
      else if (stand) standOp = Date.now() - VERS + 5000; // storing: de oude stand nog 5 s gebruiken, dan opnieuw proberen
      standBezig = null;
      return stand;
    });
    try { if (ctx && ctx.waitUntil) ctx.waitUntil(standBezig); } catch (e) {}
  }
  return stand || standBezig; // is er al een stand, dan hoeft de bezoeker niet te wachten
}

function pagina(html, id, pad, test, request) {
  const headers = {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': test ? 'no-store' : 'public, max-age=0, must-revalidate',
    'x-funnel-versie': String(id).slice(0, 8) + (test ? '-test' : ''),
  };
  if (test || pad === '/funnel-test') headers['x-robots-tag'] = 'noindex, nofollow';
  return new Response(request.method === 'HEAD' ? null : html, { status: 200, headers });
}

const BALK = '<div style="position:fixed;left:12px;bottom:12px;z-index:2147483647;pointer-events:none;font:600 12px -apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;color:#1a1405;background:#E4C37A;padding:6px 12px;border-radius:999px;box-shadow:0 6px 20px -8px rgba(0,0,0,.5)">Testversie · nog niet live</div>';
function metBalk(h) {
  const i = h.toLowerCase().lastIndexOf('</body');
  return i >= 0 ? h.slice(0, i) + BALK + h.slice(i) : h + BALK;
}

export default async function middleware(request, ctx) {
  try {
    if (request.method !== 'GET' && request.method !== 'HEAD') return door();
    const url = new URL(request.url);
    const pad = url.pathname.replace(/\/+$/, '') || '/';
    const fv = url.searchParams.get('fv');
    if (fv) {
      if (!UUID.test(fv)) return door();
      const v = await rpc('os_funnel_html', { p_pad: pad, p_versie: fv }, 5000);
      if (!v || typeof v.html !== 'string' || !v.html) return door();
      return pagina(v.status === 'live' ? v.html : metBalk(v.html), v.id, pad, true, request);
    }
    const s = await haalStand(ctx);
    const id = s && s[pad];
    if (!id) return door();
    let html = paginas.get(id);
    if (!html) {
      const v = await rpc('os_funnel_html', { p_pad: pad, p_versie: null }, 4000);
      if (!v || typeof v.html !== 'string' || !v.html) return door();
      html = v.html;
      paginas.set(v.id, html);
      if (paginas.size > 30) paginas.delete(paginas.keys().next().value);
      return pagina(html, v.id, pad, false, request);
    }
    return pagina(html, id, pad, false, request);
  } catch (e) {
    return door();
  }
}
