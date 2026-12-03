const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Redis } = require('@upstash/redis');
const { randomUUID } = require('crypto');

const DB_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const DB_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
const redis = DB_URL && DB_TOKEN ? new Redis({ url: DB_URL, token: DB_TOKEN }) : null;

const CTX = "Сен — ақылды әрі мейірімді AI көмекшісің. Қолданушы кез келген тақырыпта (оқу, есеп, код, тіл, өмір, ғылым т.б.) сұрақ қоя алады — әрқайсысына түсінікті әрі дұрыс жауап бер. Егер сұрақ осы жоба туралы болса, мына деректерді қолдан: «Асханадағы кезекті жою» рационализаторлық ұсынысы. Мектеп асханасында үзіліс ~20 минут, кезек ~12 минут, оқушы тамақ ішуге үлгермейді. Шешім: оқушы тамақты сабақ кезінде QR-форма немесе сынып жетекшісі арқылы алдын ала таңдайды, асхана дайындап нөмірленген науаға салады, үзілісте оқушы нөмірімен ~8 секундта алады, ақы алдын ала төленеді. Артықшылығы: кезек ~12-ден ~2 минутқа, тамаққа көбірек уақыт, қалдық аз, сатылым артады, қымбат жабдық керек емес. Бастапқы шығын шамамен 20 000 ₸. Тәуекел: телефоны жоқ оқушыларға қағаз талон. Жоспар 5 апта: өлшеу, дайындық, бір сыныппен сынақ, кеңейту, есеп. Жоба сандары — болжам екенін ұмытпа. Ережелер: қолданушы қай тілде жазса, сол тілде жауап бер (әдепкі — қазақша); жауап қысқа әрі нақты болсын (сұрақ күрделі болса — толығырақ); білмесең, ашық айт, ештеңе ойдан шығарма.";
const MODELS = ['gemini-flash-latest', 'gemini-2.5-flash', 'gemini-flash-lite-latest', 'gemini-2.5-flash-lite', 'gemini-2.0-flash'];
const pub = (u) => ({ id: u.id, name: u.name, email: u.email });
const sign = (u) => jwt.sign({ uid: u.id, email: u.email }, process.env.JWT_SECRET, { expiresIn: '30d' });
const lastN = (h, n) => (Array.isArray(h) ? h : []).slice(-n);

async function auth(req) {
  const h = req.headers.authorization || '';
  try {
    const p = jwt.verify(h.startsWith('Bearer ') ? h.slice(7) : '', process.env.JWT_SECRET);
    const u = await redis.get('user:' + p.email);
    return u && u.id === p.uid ? u : null;
  } catch (e) { return null; }
}

async function gemini(system, contents) {
  const t0 = Date.now();
  let last;
  for (let round = 0; round < 2; round++) {
    for (const m of MODELS) {
      if (Date.now() - t0 > 24000) throw last || new Error('Timeout');
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
          body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents, generationConfig: { temperature: 0.7, maxOutputTokens: 1024 } }),
          signal: AbortSignal.timeout(12000)
        });
        if (r.status === 404) continue;
        const j = await r.json().catch(() => ({}));
        if (!r.ok) { last = new Error((j.error && j.error.message) || 'HTTP ' + r.status); if ([429, 500, 503, 504].includes(r.status)) continue; throw last; }
        const parts = (((j.candidates || [])[0] || {}).content || {}).parts;
        const text = parts ? parts.map((p) => p.text || '').join('') : '';
        if (text) return text;
        throw new Error('Empty reply');
      } catch (e) { last = e; }
    }
    if (!round) await new Promise((r) => setTimeout(r, 1500));
  }
  throw last || new Error('No model');
}

module.exports = async (req, res) => {
  const route = req.url.split('?')[0].replace(/\/+$/, '');
  if (route === '/api/health') return res.status(200).json({ ok: true });
  if (!process.env.JWT_SECRET || !process.env.GEMINI_API_KEY) return res.status(500).json({ error: 'Сервер бапталмаған (JWT_SECRET / GEMINI_API_KEY жоқ)' });
  if (!redis) return res.status(500).json({ error: 'Дерекқор қосылмаған (Upstash Redis)' });
  let body = req.body || {};
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }

  try {
    if (route === '/api/register' && req.method === 'POST') {
      const name = String(body.name || '').trim(), email = String(body.email || '').trim().toLowerCase(), password = String(body.password || '');
      if (name.length < 1 || name.length > 40) return res.status(400).json({ error: 'Атыңызды енгізіңіз (1–40 таңба)' });
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) return res.status(400).json({ error: 'Email дұрыс емес' });
      if (password.length < 6 || password.length > 100) return res.status(400).json({ error: 'Құпиясөз кемінде 6 таңба болсын' });
      const u = { id: randomUUID(), name, email, pass: await bcrypt.hash(password, 10), created: Date.now() };
      const ok = await redis.set('user:' + email, u, { nx: true });
      if (!ok) return res.status(409).json({ error: 'Бұл email тіркелген' });
      return res.status(200).json({ token: sign(u), user: pub(u), history: [] });
    }

    if (route === '/api/login' && req.method === 'POST') {
      const email = String(body.email || '').trim().toLowerCase(), password = String(body.password || '');
      const u = await redis.get('user:' + email);
      if (!u || !(await bcrypt.compare(password, u.pass))) return res.status(401).json({ error: 'Email немесе құпиясөз қате' });
      const h = await redis.get('hist:' + u.id);
      return res.status(200).json({ token: sign(u), user: pub(u), history: lastN(h, 30) });
    }

    if (route === '/api/me' && req.method === 'GET') {
      const u = await auth(req);
      if (!u) return res.status(401).json({ error: 'Қайта кіріңіз' });
      const h = await redis.get('hist:' + u.id);
      return res.status(200).json({ user: pub(u), history: lastN(h, 30) });
    }

    if (route === '/api/chat' && req.method === 'POST') {
      const u = await auth(req);
      if (!u) return res.status(401).json({ error: 'Қайта кіріңіз' });
      const message = String(body.message || '').trim().slice(0, 2000), live = String(body.live || '').slice(0, 600);
      if (!message) return res.status(400).json({ error: 'Бос сұрақ' });
      const old = lastN(await redis.get('hist:' + u.id), 60);
      const rows = lastN(old, 12);
      while (rows.length && rows[0].role !== 'user') rows.shift();
      const contents = rows.map((r) => ({ role: r.role, parts: [{ text: r.text }] })).concat([{ role: 'user', parts: [{ text: message }] }]);
      let reply;
      try {
        reply = await gemini(CTX + '\nАғымдағы калькулятор сандары: ' + live + '\nҚолданушының аты: ' + u.name, contents);
      } catch (e) {
        console.error('Gemini:', e.message);
        return res.status(502).json({ error: 'AI қазір қолжетімсіз, кейінірек қайталаңыз' });
      }
      await redis.set('hist:' + u.id, lastN(old.concat([{ role: 'user', text: message }, { role: 'model', text: reply }]), 60));
      return res.status(200).json({ reply });
    }
    return res.status(404).json({ error: 'Not found' });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Сервер қатесі' });
  }
};
