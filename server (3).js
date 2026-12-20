import 'dotenv/config';
import express from 'express';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_ANON_KEY (see .env)');
  process.exit(1);
}

const INDEX_HTML = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const ID_RE = /^[a-f0-9]{32}$/;
const MAX_BYTES = 204800; // 200 KB
const clientOpts = { auth: { persistSession: false, autoRefreshToken: false } };

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});
// Only the app's pages may be indexed. Loader links and the API never.
app.use(['/s', '/api'], (req, res, next) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  next();
});

/* ---------- helpers ---------- */
const anon = () => createClient(SUPABASE_URL, SUPABASE_ANON_KEY, clientOpts);

// Verifies the user's JWT on the server and returns a client that runs AS that
// user, so Row Level Security limits every query to their own scripts.
async function requireUser(req, res) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  if (!token) { res.status(401).json({ error: 'Not signed in' }); return false; }
  const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { ...clientOpts, global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data, error } = await db.auth.getUser(token);
  if (error || !data?.user) { res.status(401).json({ error: 'Session expired. Sign in again.' }); return false; }
  req.db = db;
  req.user = data.user;
  return true;
}
const user = (fn) => async (req, res, next) => {
  try {
    if (await requireUser(req, res)) await fn(req, res);
  } catch (e) { next(e); }
};

function baseUrl(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  let proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0];
  if (/^(localhost|127\.|192\.168\.|10\.)/.test(host || '')) proto = 'http';
  return `${proto}://${host}`;
}
function decorate(req, row) {
  const url = `${baseUrl(req)}/s/${row.script_id}`;
  return { ...row, url, loadstring: `loadstring(game:HttpGet("${url}"))()` };
}
const cleanName = (n) => String(n ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 80);
const COLS = 'script_id,name,size_bytes,created_at,updated_at,expires_at';

/* ---------- pages ---------- */
const CONTACT = process.env.CONTACT_EMAIL || '';
const PAGE_STYLE = `body{margin:0;background:#08080b;color:#ececf3;font:16px/1.65 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}main{max-width:720px;margin:0 auto;padding:28px 18px 70px}h1{font-size:1.6rem;margin:.6em 0 .2em}h2{font-size:1.1rem;margin-top:28px;color:#c084fc}a{color:#c084fc}li{margin:6px 0}.muted{color:#8d8d9e;font-size:.9rem}`;
const infoPage = (req, path, title, desc, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} | Vault Script RBLX</title><meta name="description" content="${desc}"><link rel="canonical" href="${baseUrl(req)}${path}"><meta name="theme-color" content="#08080b"><style>${PAGE_STYLE}</style></head><body><main><p><a href="/">&larr; Vault Script RBLX</a></p>${body}</main></body></html>`;

app.get('/', (req, res) => res.type('html').send(INDEX_HTML.replaceAll('%%BASE%%', baseUrl(req))));

app.get('/robots.txt', (req, res) => {
  res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /s/\nDisallow: /api/\n\nSitemap: ${baseUrl(req)}/sitemap.xml\n`);
});
app.get('/sitemap.xml', (req, res) => {
  const b = baseUrl(req);
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['/', '/terms', '/privacy'].map((p) => `<url><loc>${b}${p}</loc></url>`).join('')}</urlset>`);
});

app.get('/terms', (req, res) => res.type('html').send(infoPage(req, '/terms', 'Terms of Use',
  'Rules for using Vault Script RBLX: allowed content, community reports, limits of the free plan.', `
<h1>Terms of Use</h1><p class="muted">Last updated: December 2026. Vault Script RBLX is a beta service.</p>
<h2>The service</h2><p>Vault Script RBLX hosts Lua scripts you upload and gives each one a loader link (loadstring). It also has a Community section where you can publish one script for others to use.</p>
<h2>Your account</h2><p>You are responsible for your account and for everything you upload. You must be old enough to use online services in your country. Do not share your password.</p>
<h2>What you may not upload</h2><ul>
<li>Malware, backdoors, loggers or anything that steals accounts, passwords, cookies or personal data.</li>
<li>Phishing, scams or fake scripts that trick people.</li>
<li>Content that is illegal or that infringes someone else's rights.</li>
<li>Scripts meant to harm other users or damage their devices or accounts.</li></ul>
<p>Do not put secrets (keys, tokens, webhooks) in scripts. Anything that runs on a user's device can be recovered by that user, and a loader link works for anyone who has it.</p>
<h2>Community and reports</h2><p>Any signed-in user whose account is at least 24 hours old can report a script. When 3 different accounts report the same script, it is removed automatically and its author cannot upload anything for 10 days. We may also remove content or accounts at any time, for example for breaking these rules.</p>
<h2>Free plan limits</h2><p>You can create 2 scripts per 12 days. Each script and its loadstring work for 7 days, after which the loader stops working. You can have one Community post at a time. Paid plans are not available yet. Limits may change.</p>
<h2>No warranty</h2><p>The service is provided as is, during beta, without any guarantee of availability. We may change or stop it at any time. We are not responsible for what users upload or for how scripts are used.</p>
${CONTACT ? `<h2>Contact</h2><p><a href="mailto:${CONTACT}">${CONTACT}</a></p>` : ''}`)));

app.get('/privacy', (req, res) => res.type('html').send(infoPage(req, '/privacy', 'Privacy Policy',
  'What data Vault Script RBLX stores and how it is used.', `
<h1>Privacy Policy</h1><p class="muted">Last updated: December 2026.</p>
<h2>What we store</h2><ul>
<li>Your email address and password (the password is handled by our authentication provider and is not readable by us).</li>
<li>Your profile: name and optional profile photo, plus badges if we gave you one.</li>
<li>Your scripts, Community post, thumbnails, and the reports you send.</li>
<li>Technical data such as IP address and request logs, kept by our hosting provider.</li></ul>
<h2>How we use it</h2><p>To run your account, show your scripts, serve loader links, apply the limits of the free plan, and handle reports and abuse. We do not sell your data.</p>
<h2>Who processes it</h2><p>Supabase (accounts, database and file storage) and Vercel (hosting). Your name, photo and any script you publish to the Community are visible to other signed-in users. Anyone with a loader link can load that script.</p>
<h2>Cookies and tracking</h2><p>Your login session is kept in your browser's local storage. There is currently no advertising or analytics tracking on this site. If that changes, this page will be updated.</p>
<h2>Your choices</h2><p>You can delete your scripts and Community post at any time. To ask for your account and data to be deleted, contact us.</p>
${CONTACT ? `<h2>Contact</h2><p><a href="mailto:${CONTACT}">${CONTACT}</a></p>` : ''}`)));

app.get('/api/config', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ supabaseUrl: SUPABASE_URL, supabaseAnonKey: SUPABASE_ANON_KEY });
});

/* ---------- user API ---------- */
app.get('/api/list', user(async (req, res) => {
  const [list, quota] = await Promise.all([
    req.db.from('pub_scripts').select(COLS).order('created_at', { ascending: false }),
    req.db.rpc('pub_quota'),
  ]);
  if (list.error) throw new Error(list.error.message);
  if (quota.error) throw new Error(quota.error.message);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ total: list.data.length, quota: quota.data, scripts: list.data.map((r) => decorate(req, r)) });
}));

app.get('/api/get', user(async (req, res) => {
  const id = String(req.query.id || '');
  if (!ID_RE.test(id)) return res.status(400).json({ error: 'Invalid script ID.' });
  const { data, error } = await req.db.from('pub_scripts')
    .select(COLS + ',content').eq('script_id', id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return res.status(404).json({ error: 'Script not found.' });
  res.setHeader('Cache-Control', 'no-store');
  res.json(data);
}));

async function saveScript(req, res) {
  const isUpdate = req.method === 'PUT';
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const name = cleanName(body.name);
  const content = typeof body.content === 'string' ? body.content : null;
  if (!name) return res.status(400).json({ error: 'Script name is required.' });
  if (content === null || !content.trim()) return res.status(400).json({ error: 'Script is empty.' });
  const size = Buffer.byteLength(content, 'utf8');
  if (size > MAX_BYTES) return res.status(413).json({ error: 'Script is larger than 200 KB.' });

  let q;
  if (isUpdate) {
    const id = String(body.script_id || '');
    if (!ID_RE.test(id)) return res.status(400).json({ error: 'Invalid script ID.' });
    q = req.db.from('pub_scripts').update({ name, content, size_bytes: size }).eq('script_id', id).select(COLS).maybeSingle();
  } else {
    q = req.db.from('pub_scripts').insert({ name, content, size_bytes: size }).select(COLS).single();
  }
  const { data, error } = await q;
  if (error) {
    if (String(error.message).includes('LIMIT_REACHED')) {
      return res.status(403).json({
        code: 'limit',
        error: 'Free plan limit reached: 2 scripts every 12 days. Plans are coming soon.',
      });
    }
    throw new Error(error.message);
  }
  if (!data) return res.status(404).json({ error: 'Script not found, or it has expired and can no longer be edited.' });
  res.status(isUpdate ? 200 : 201).json(decorate(req, data));
}
app.post('/api/upload', user(saveScript));
app.put('/api/upload', user(saveScript));

app.delete('/api/delete', user(async (req, res) => {
  const id = String(req.body?.script_id || req.query.id || '');
  if (!ID_RE.test(id)) return res.status(400).json({ error: 'Invalid script ID.' });
  const { data, error } = await req.db.from('pub_scripts').delete().eq('script_id', id).select('script_id');
  if (error) throw new Error(error.message);
  if (!data?.length) return res.status(404).json({ error: 'Script not found.' });
  res.json({ deleted: id });
}));

/* ---------- loader (what Roblox's game:HttpGet calls) ---------- */
// A normal browser tab sends these headers; Roblox/executors do not.
const isBrowser = (req) =>
  req.headers['sec-fetch-dest'] === 'document' ||
  req.headers['sec-fetch-mode'] === 'navigate' ||
  String(req.headers.accept || '').includes('text/html');

app.get('/s/:id', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Vary', 'Accept, Sec-Fetch-Mode, Sec-Fetch-Dest');
  if (isBrowser(req)) return res.redirect(302, '/');
  res.type('text/plain; charset=utf-8');
  const id = String(req.params.id || '');
  if (!ID_RE.test(id)) return res.status(404).send('-- not found');
  try {
    const { data, error } = await anon().rpc('pub_get_script', { p_script_id: id });
    if (error) throw new Error(error.message);
    if (!data) return res.status(404).send('-- not found');
    if (data.expired) return res.status(410).send('-- This script has expired');
    res.send(data.content);
  } catch (e) {
    console.error(e);
    res.status(500).send('-- server error');
  }
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: err?.message || 'Server error' });
});

if (!process.env.VERCEL) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`Vault Script (public) running on http://localhost:${port}`));
}
export default app;
