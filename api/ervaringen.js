// Plaats als api/ervaringen.js in het Vercel-project van salarazimi.nl.
// Vervangt de eerdere versie: de videoknop gaat nu naar de openbare Canva-pagina.
// Omgevingsvariabele: TELLER_URL = de web-app-link uit het Apps Script van Salar.
// Telt openingen, kliks en afmeldingen, en stuurt mensen daarna door.
const PAGINA = 'https://salarazimi.my.canva.site/ervaringen';
const AGENDA = 'https://calendly.com/alexander-salarazimi/consultancygesprek-expert-salar-azimi';
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

async function meld(e, i, ms) {
  if (!process.env.TELLER_URL || !/^\d{1,4}-[0-9a-f]{12}$/.test(i)) return false;
  try {
    const r = await fetch(process.env.TELLER_URL, { method: 'POST', body: JSON.stringify({ e, i }), signal: AbortSignal.timeout(ms) });
    return (await r.text()).trim() === 'ok';
  } catch { return false; }
}
const pagina = (titel, tekst, knop) => `<!doctype html><html lang="nl"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${titel}</title><body style="font:18px/1.5 system-ui,sans-serif;background:#f5f7fb;color:#1d1d1f;display:grid;place-items:center;min-height:90vh;margin:0;padding:20px"><main style="max-width:440px;background:#fff;border-radius:24px;padding:32px"><h1 style="font-size:26px;margin:0 0 10px">${titel}</h1><p>${tekst}</p>${knop ? '<form method="post"><button style="font:inherit;font-weight:600;border:0;border-radius:999px;padding:13px 24px;background:#1d1d1f;color:#fff;cursor:pointer">Ja, meld me af</button></form>' : ''}</main></body></html>`;

module.exports = async (req, res) => {
  const q = req.query || {}, e = String(q.e || 'video'), i = String(q.i || '');
  res.setHeader('Cache-Control', 'no-store');
  if (e === 'open') { await meld('open', i, 8000); res.setHeader('Content-Type', 'image/gif'); return res.status(200).send(GIF); }
  if (e === 'af') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (req.method !== 'POST') return res.status(200).send(pagina('Afmelden', 'Wil je geen mails van Salar Azimi meer ontvangen?', true));
    const ok = await meld('af', i, 25000);
    return res.status(ok ? 200 : 502).send(ok ? pagina('Je bent afgemeld', 'Je krijgt geen mails meer van ons.') : pagina('Dat lukte niet', 'Antwoord met "stop" op de mail, dan halen we je van de lijst.'));
  }
  await meld(e === 'agenda' ? 'agenda' : 'video', i, 2500);
  res.setHeader('Location', e === 'agenda' ? AGENDA : PAGINA);
  return res.status(302).end();
};
