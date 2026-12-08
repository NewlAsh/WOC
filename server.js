require('dotenv').config();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');

const PROD = process.env.NODE_ENV === 'production';
const PORT = process.env.PORT || 3000;
const COOKIE = 'woc_session';
const SESSION_HOURS = 12;
const KINDS = { topics: 'topic', problems: 'problem', resources: 'resource' };

if (!process.env.DATABASE_URL) { console.error('DATABASE_URL is required'); process.exit(1); }
if (!process.env.MEMBER_PASSCODE) { console.error('MEMBER_PASSCODE is required'); process.exit(1); }
const MEMBER_USERNAME = process.env.MEMBER_USERNAME || 'iiitvcc_member';

let JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  if (PROD) { console.error('JWT_SECRET is required in production'); process.exit(1); }
  JWT_SECRET = crypto.randomBytes(32).toString('hex'); // dev only: sessions reset on restart
  console.warn('JWT_SECRET not set - using a random one (sessions reset on restart)');
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
});

const app = express();
if (process.env.TRUST_PROXY || PROD) app.set('trust proxy', Number(process.env.TRUST_PROXY || 1));
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", 'https://fonts.googleapis.com'],
      fontSrc: ['https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'data:'],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      upgradeInsecureRequests: PROD ? [] : null,   
    },
  },
}));
app.use(express.json({ limit: '10kb' }));
app.use(cookieParser());

// ---------- rate limiting ----------
// Failed logins only: 5 per 15 min per IP. Successful logins don't count.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Try again in 15 minutes.' },
});
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests. Slow down.' },
});
app.use('/api', apiLimiter);

// ---------- auth ----------
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 12);

function readSession(req) {
  const token = req.cookies[COOKIE];
  if (!token) return null;
  try { return jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] }); } catch { return null; }
}
function requireAuth(req, res, next) {
  const session = readSession(req);
  if (!session) return res.status(401).json({ error: 'Login required' });
  req.memberId = Number(session.sub);
  next();
}

app.post('/api/login', loginLimiter, async (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string' || username.length > 100 || password.length > 200) {
    return res.status(400).json({ error: 'Invalid request' });
  }
  const { rows } = await pool.query('SELECT id, password_hash FROM members WHERE username = $1', [username]);
  const member = rows[0];
  // Always run a bcrypt compare so response time doesn't reveal whether the username exists.
  const ok = await bcrypt.compare(password, member ? member.password_hash : DUMMY_HASH);
  if (!member || !ok) return res.status(401).json({ error: 'Incorrect username or password' });

  const token = jwt.sign({}, JWT_SECRET, { algorithm: 'HS256', subject: String(member.id), expiresIn: `${SESSION_HOURS}h` });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: PROD,
    maxAge: SESSION_HOURS * 3600 * 1000,
    path: '/',
  });
  res.json({ ok: true });
});

app.post('/api/logout', (req, res) => {
  res.clearCookie(COOKIE, { httpOnly: true, sameSite: 'strict', secure: PROD, path: '/' });
  res.json({ ok: true });
});

app.get('/api/me', (req, res) => res.json({ authenticated: !!readSession(req) }));

// ---------- content ----------
app.get('/api/weeks', async (req, res) => {
  const { rows } = await pool.query('SELECT id, week, kind, title, url FROM items ORDER BY week, id');
  const weeks = Array.from({ length: 4 }, () => ({ topics: [], problems: [], resources: [] }));
  for (const r of rows) {
    if (r.kind === 'topic') weeks[r.week].topics.push({ id: r.id, title: r.title });
    else weeks[r.week][r.kind + 's'].push({ id: r.id, title: r.title, url: r.url });
  }
  res.set('Cache-Control', 'no-store').json(weeks);
});

function cleanUrl(s) {
  try {
    const u = new URL(String(s).trim());
    return ['http:', 'https:'].includes(u.protocol) ? u.href : null;
  } catch { return null; }
}

app.post('/api/items', requireAuth, async (req, res) => {
  const { week, kind, title, url } = req.body || {};
  const k = KINDS[kind];
  if (!Number.isInteger(week) || week < 0 || week > 3) return res.status(400).json({ error: 'Invalid week' });
  if (!k) return res.status(400).json({ error: 'Invalid kind' });
  const t = typeof title === 'string' ? title.trim() : '';
  const max = k === 'topic' ? 100 : 120;
  if (!t || t.length > max) return res.status(400).json({ error: `Title is required (max ${max} chars)` });
  let u = null;
  if (k !== 'topic') {
    u = cleanUrl(url);
    if (!u || u.length > 2000) return res.status(400).json({ error: 'Enter a valid http(s) URL' });
  }
  const { rows } = await pool.query(
    'INSERT INTO items (week, kind, title, url, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id, week, kind, title, url',
    [week, k, t, u, req.memberId]
  );
  res.status(201).json(rows[0]);
});

app.delete('/api/items/:id', requireAuth, async (req, res) => {
  if (!/^\d{1,9}$/.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
  const { rowCount } = await pool.query('DELETE FROM items WHERE id = $1', [Number(req.params.id)]);
  if (!rowCount) return res.status(404).json({ error: 'Not found' });
  res.json({ ok: true });
});

app.get('/healthz', (req, res) => res.send('ok'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.use(express.static(path.join(__dirname, 'public')));

app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') return res.status(400).json({ error: 'Bad request body' });
  console.error(err);
  res.status(500).json({ error: 'Server error' });
});

// ---------- boot ----------
(async () => {
  await pool.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  // Env is the source of truth for the member login: hash it and upsert on every boot.
  const hash = await bcrypt.hash(process.env.MEMBER_PASSCODE, 12);
  await pool.query(
    `INSERT INTO members (username, password_hash) VALUES ($1, $2)
     ON CONFLICT (username) DO UPDATE SET password_hash = EXCLUDED.password_hash`,
    [MEMBER_USERNAME, hash]
  );
  app.listen(PORT, () => console.log(`Winter of Code running on :${PORT}`));
})().catch((e) => { console.error('Startup failed:', e); process.exit(1); });
