// Vercel serverless functie: ontvangt alle formulieren van salarazimi.nl.
// 1) Elke aanvraag wordt gelogd (Vercel → Project → Logs, zoek op "AANVRAAG"), dus er gaat nooit iets verloren.
// 2) Daarna wordt hij gemaild via Resend (resend.com).
// Instellen in Vercel → Project → Settings → Environment Variables:
//   RESEND_API_KEY = re_...                      (verplicht om te mailen)
//   MAIL_FROM      = Website <website@salarazimi.nl>  (domein moet in Resend geverifieerd zijn)
//   MAIL_TO        = alexander@salarazimi.nl     (optioneel, dit is de standaard)
//   MAIL_CC        = marketing@salarazimi.nl     (optioneel, dit is de standaard)
module.exports = async function handler(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ ok: false }); return; }
  let d = req.body;
  if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = {}; } }
  d = d || {};
  if (d._honey) { res.status(200).json({ ok: true }); return; } // spam
  const subject = String(d._subject || 'Aanvraag via de website').slice(0, 200);
  const fields = Object.keys(d).filter(k => k[0] !== '_').map(k => [k, String(d[k]).slice(0, 4000)]);
  console.log('AANVRAAG', JSON.stringify({ tijd: new Date().toISOString(), onderwerp: subject, velden: Object.fromEntries(fields) }));
  // 3) Lead naar het CRM (app.salarazimi.nl → CRM → Leads) + pushmelding voor de closers. Mag nooit het formulier breken.
  await Promise.allSettled([naarCrm(d, subject, fields), pushMelding(d, subject, fields)]);
  const key = process.env.RESEND_API_KEY;
  if (!key) { res.status(200).json({ ok: true, mailed: false }); return; }
  const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const html = '<h2 style="font-family:Arial">' + esc(subject) + '</h2><table style="font-family:Arial;font-size:14px;border-collapse:collapse">' +
    fields.map(([k, v]) => '<tr><td style="padding:6px 12px;border:1px solid #ddd;font-weight:bold;vertical-align:top">' + esc(k) + '</td><td style="padding:6px 12px;border:1px solid #ddd">' + esc(v).replace(/\n/g, '<br>') + '</td></tr>').join('') + '</table>';
  const email = (fields.find(([k]) => /mail/i.test(k)) || [])[1];
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.MAIL_FROM || 'Website <onboarding@resend.dev>',
        to: [process.env.MAIL_TO || 'alexander@salarazimi.nl'],
        cc: (process.env.MAIL_CC || 'marketing@salarazimi.nl').split(',').map(s => s.trim()).filter(Boolean),
        reply_to: email && /@/.test(email) ? email : undefined,
        subject, html
      })
    });
    const out = await r.json().catch(() => ({}));
    if (!r.ok) { console.log('MAIL MISLUKT', r.status, JSON.stringify(out)); res.status(200).json({ ok: true, mailed: false }); return; }
    res.status(200).json({ ok: true, mailed: true });
  } catch (e) {
    console.log('MAIL FOUT', String(e)); res.status(200).json({ ok: true, mailed: false });
  }
};

// ---- CRM-koppeling -------------------------------------------------------
// Zelfde publieke aanmeld-functie als het aanmeldformulier van de app (publishable key, alleen aanmelden).
const CRM_URL = process.env.CRM_URL || 'https://rvmvabwxmwgehwsfxbrt.supabase.co';
const CRM_KEY = process.env.CRM_KEY || 'sb_publishable_2XVBN_EfweQ2BHokfwVf2w_sShErQGY';
const CRM_AGENCY = process.env.CRM_AGENCY || 'salar';
// Push via ntfy (gratis app, iOS/Android). Closers abonneren op dit kanaal. Leeg maken = uit.
const NTFY_TOPIC = process.env.NTFY_TOPIC === undefined ? 'salar-leads-700cb9fa9d4c' : process.env.NTFY_TOPIC;
const GEEN_LEAD = /sollicitatie|spreker/i;

function veld(fields, re) { const f = fields.find(([k]) => re.test(k)); return f ? f[1].trim() : ''; }
function herkomst(d) {
  let q = new URLSearchParams('');
  try { q = new URL(String(d.Pagina || '')).searchParams; } catch (e) {}
  const src = (q.get('bron') || q.get('utm_source') || '').toLowerCase();
  const ad = q.get('fbclid') || /meta|facebook|instagram|fb|ig/.test(src) && /ad|paid|cpc/.test((q.get('utm_medium') || src).toLowerCase()) || src === 'meta_ad';
  return {
    bron: ad ? 'meta_ad' : 'website',
    campagne_id: q.get('campagne') || q.get('utm_campaign') || '',
    advertentie_id: q.get('advertentie') || q.get('utm_content') || ''
  };
}
function leadVan(d, subject, fields) {
  const voor = veld(fields, /^voornaam/i), achter = veld(fields, /^achternaam/i);
  const naam = (veld(fields, /^(volledige )?naam/i) || (voor + ' ' + achter)).trim();
  const email = veld(fields, /mail/i);
  if (!naam || !/@/.test(email)) return null;
  const pagina = String(d.Pagina || '');
  const h = herkomst(d);
  const rest = fields.filter(([k]) => !/naam|mail|tel|whatsapp|mobiel|pagina/i.test(k)).map(([k, v]) => k + ': ' + v).join(' · ');
  return {
    naam, email,
    telefoon: veld(fields, /tel|whatsapp|mobiel/i),
    instagram: veld(fields, /instagram/i),
    product_interesse: /marrakech/i.test(subject + pagina) ? 'marrakech' : /mastermind/i.test(subject + pagina) ? 'mastermind' : 'overig',
    branche: '', doel: veld(fields, /doel/i),
    obstakel_tekst: (subject + (rest ? ' — ' + rest : '')).slice(0, 1500),
    bron: h.bron, campagne_id: h.campagne_id, advertentie_id: h.advertentie_id
  };
}
async function naarCrm(d, subject, fields) {
  try {
    if (GEEN_LEAD.test(subject)) return;
    const p = leadVan(d, subject, fields);
    if (!p) return;
    const r = await fetch(CRM_URL + '/rest/v1/rpc/crm_aanmelden', {
      method: 'POST', signal: AbortSignal.timeout(5000),
      headers: { apikey: CRM_KEY, Authorization: 'Bearer ' + CRM_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_agency: CRM_AGENCY, p })
    });
    console.log('CRM', r.status, (await r.text()).slice(0, 200));
  } catch (e) { console.log('CRM FOUT', String(e)); }
}
async function pushMelding(d, subject, fields) {
  try {
    if (!NTFY_TOPIC || GEEN_LEAD.test(subject)) return;
    const p = leadVan(d, subject, fields);
    if (!p) return;
    // Bewust alleen voornaam + herkomst: geen e-mail of telefoon naar een externe dienst.
    const wat = subject.replace(/ · website$/, '').replace(/ · .*$/, '').slice(0, 60);
    const r = await fetch('https://ntfy.sh', {
      method: 'POST', signal: AbortSignal.timeout(4000), headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic: NTFY_TOPIC, title: 'Nieuwe lead: ' + p.naam.split(' ')[0],
        message: wat + ' · ' + (p.bron === 'meta_ad' ? 'via ad' + (p.campagne_id ? ' (' + p.campagne_id + ')' : '') : 'via website') + '. Open het CRM om op te volgen.',
        click: 'https://app.salarazimi.nl/', tags: ['bell'], priority: 4
      })
    });
    console.log('PUSH', r.status);
  } catch (e) { console.log('PUSH FOUT', String(e)); }
}
