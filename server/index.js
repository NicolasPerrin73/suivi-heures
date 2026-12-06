import 'dotenv/config';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import mariadb from 'mariadb';
import nodemailer from 'nodemailer';

const scrypt = promisify(crypto.scrypt);
const app = express();
const isProduction = process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT || 3000);
const sessionTtlMs = 30 * 24 * 60 * 60 * 1000;
for (const name of ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME']) {
  if (!process.env[name]) throw new Error(`Variable d’environnement requise manquante : ${name}`);
}
const pool = mariadb.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  connectionLimit: 5,
  timezone: 'Z',
  bigIntAsNumber: true,
});
const root = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(root, '../dist/public');

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(helmet());
app.use(express.json({ limit: '16kb' }));

const windows = new Map();
function limitRequests(name, max, durationMs) {
  return (req, res, next) => {
    const key = `${name}:${req.ip}`;
    const now = Date.now();
    let entry = windows.get(key);
    if (!entry || entry.until <= now) entry = { count: 0, until: now + durationMs };
    entry.count += 1;
    windows.set(key, entry);
    if (windows.size > 2000) {
      for (const [candidate, item] of windows) if (item.until <= now) windows.delete(candidate);
    }
    res.set('RateLimit-Limit', String(max));
    res.set('RateLimit-Remaining', String(Math.max(0, max - entry.count)));
    if (entry.count > max) return res.status(429).json({ error: 'Trop de tentatives. Réessaie plus tard.' });
    next();
  };
}

function cleanText(value, maxLength) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, maxLength) : '';
}
function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}
function validEmail(value) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
function token() {
  return crypto.randomBytes(32).toString('base64url');
}
function tokenHash(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}
function setSessionCookie(res, value, maxAge = sessionTtlMs) {
  res.cookie('suivi_session', value, {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    path: '/',
    maxAge,
  });
}
function clearSessionCookie(res) {
  res.clearCookie('suivi_session', { httpOnly: true, secure: isProduction, sameSite: 'lax', path: '/' });
}
function getCookie(req, name) {
  const item = (req.headers.cookie || '').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  return item ? decodeURIComponent(item.slice(name.length + 1)) : '';
}
function publicUser(row) {
  return { id: Number(row.id), firstName: row.first_name, lastName: row.last_name, email: row.email };
}
function mailTransport() {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD } = process.env;
  if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASSWORD) throw new Error('SMTP_NOT_CONFIGURED');
  return nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT),
    secure: Number(SMTP_PORT) === 465,
    auth: { user: SMTP_USER, pass: SMTP_PASSWORD },
  });
}
function publicBaseUrl() {
  const value = process.env.PUBLIC_BASE_URL;
  if (!value) throw new Error('PUBLIC_BASE_URL_NOT_CONFIGURED');
  return value.replace(/\/$/, '');
}
async function sendMail({ to, subject, text }) {
  const transport = mailTransport();
  await transport.sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to,
    subject,
    text,
  });
}
async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = await scrypt(password, salt, 64);
  return { salt, hash: Buffer.from(hash).toString('hex') };
}
async function verifyPassword(password, salt, expected) {
  const actual = Buffer.from(await scrypt(password, salt, 64));
  const expectedBuffer = Buffer.from(expected, 'hex');
  return expectedBuffer.length === actual.length && crypto.timingSafeEqual(actual, expectedBuffer);
}
function passwordProblem(value) {
  if (typeof value !== 'string' || value.length < 12) return 'Le mot de passe doit contenir au moins 12 caractères.';
  if (value.length > 200) return 'Le mot de passe est trop long.';
  return '';
}
async function createSession(connection, userId, res) {
  const rawToken = token();
  const expiresAt = new Date(Date.now() + sessionTtlMs);
  await connection.query('INSERT INTO auth_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', [tokenHash(rawToken), userId, expiresAt]);
  setSessionCookie(res, rawToken);
}
async function authenticatedUser(req, res, next) {
  try {
    const raw = getCookie(req, 'suivi_session');
    if (!raw) return res.status(401).json({ error: 'Connecte-toi pour continuer.' });
    const rows = await pool.query(
      `SELECT u.id, u.first_name, u.last_name, u.email
       FROM auth_sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP() AND u.email_verified_at IS NOT NULL LIMIT 1`,
      [tokenHash(raw)],
    );
    if (!rows.length) {
      clearSessionCookie(res);
      return res.status(401).json({ error: 'Ta session a expiré. Reconnecte-toi.' });
    }
    req.user = publicUser(rows[0]);
    next();
  } catch (error) {
    next(error);
  }
}

app.get('/api/health', async (_req, res, next) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', version: '0.1.2' });
  } catch (error) { next(error); }
});

app.post('/api/auth/register', limitRequests('register', 5, 60 * 60 * 1000), async (req, res, next) => {
  const firstName = cleanText(req.body?.firstName, 80);
  const lastName = cleanText(req.body?.lastName, 80);
  const email = normalizeEmail(req.body?.email);
  const problem = passwordProblem(req.body?.password);
  if (!firstName || !lastName || !validEmail(email)) return res.status(400).json({ error: 'Vérifie le prénom, le nom et l’adresse e-mail.' });
  if (problem) return res.status(400).json({ error: problem });
  try {
    const existing = await pool.query('SELECT id FROM users WHERE email_normalized = ? LIMIT 1', [email]);
    if (existing.length) return res.status(409).json({ error: 'Un compte existe déjà avec cette adresse e-mail.' });
    const verifyToken = token();
    const { salt, hash } = await hashPassword(req.body.password);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const result = await connection.query(
        'INSERT INTO users (first_name, last_name, email, email_normalized, password_salt, password_hash) VALUES (?, ?, ?, ?, ?, ?)',
        [firstName, lastName, email, email, salt, hash],
      );
      await connection.query(
        'INSERT INTO auth_tokens (token_hash, user_id, purpose, expires_at) VALUES (?, ?, \'email_verification\', DATE_ADD(UTC_TIMESTAMP(), INTERVAL 24 HOUR))',
        [tokenHash(verifyToken), result.insertId],
      );
      const link = `${publicBaseUrl()}/api/auth/verify?token=${encodeURIComponent(verifyToken)}`;
      await sendMail({
        to: email,
        subject: 'Confirme ton adresse e-mail · Suivi heures',
        text: `Bonjour ${firstName},\n\nOuvre ce lien valable 24 heures, puis clique sur « Confirmer mon adresse » dans l’application :\n${link}\n\nSi tu n’as pas créé de compte, ignore ce message.`,
      });
      await connection.commit();
      res.status(201).json({ message: 'Compte créé. Consulte ta boîte mail pour confirmer ton adresse avant de te connecter.' });
    } catch (error) {
      await connection.rollback();
      if (error?.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Un compte existe déjà avec cette adresse e-mail.' });
      if (error?.message === 'SMTP_NOT_CONFIGURED' || error?.message === 'PUBLIC_BASE_URL_NOT_CONFIGURED') {
        return res.status(503).json({ error: 'L’envoi des e-mails n’est pas encore configuré. Réessaie plus tard.' });
      }
      throw error;
    } finally { connection.release(); }
  } catch (error) { next(error); }
});

app.get('/api/auth/verify', async (req, res) => {
  const value = typeof req.query.token === 'string' ? req.query.token : '';
  if (!value) return res.redirect('/#verify=invalid');
  // Keep the token in the URL fragment: mail scanners can follow this GET, but
  // only an explicit confirmation in the app can consume the token.
  return res.redirect(`/#verify=${encodeURIComponent(value)}`);
});

app.post('/api/auth/verify', limitRequests('verify', 10, 60 * 60 * 1000), async (req, res, next) => {
  const value = typeof req.body?.token === 'string' ? req.body.token : '';
  if (!value) return res.status(400).json({ error: 'Le lien de confirmation est invalide ou a expiré.' });
  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    const rows = await connection.query(
      `SELECT t.user_id AS id, u.first_name, u.last_name, u.email
       FROM auth_tokens t JOIN users u ON u.id = t.user_id
       WHERE t.token_hash = ? AND t.purpose = 'email_verification' AND t.expires_at > UTC_TIMESTAMP()
       FOR UPDATE`,
      [tokenHash(value)],
    );
    if (!rows.length) {
      await connection.rollback();
      return res.status(400).json({ error: 'Ce lien a déjà été utilisé ou a expiré. Tu peux demander un nouvel e-mail de confirmation.' });
    }
    const account = rows[0];
    await connection.query('UPDATE users SET email_verified_at = COALESCE(email_verified_at, UTC_TIMESTAMP()) WHERE id = ?', [account.user_id]);
    await connection.query('DELETE FROM auth_tokens WHERE token_hash = ?', [tokenHash(value)]);
    await createSession(connection, account.user_id, res);
    await connection.commit();
    return res.json({ user: publicUser(account) });
  } catch (error) {
    if (connection) await connection.rollback();
    next(error);
  } finally { connection.release(); }
});

app.post('/api/auth/verification/resend', limitRequests('verify-resend', 5, 60 * 60 * 1000), async (req, res, next) => {
  const email = normalizeEmail(req.body?.email);
  if (!validEmail(email)) return res.status(400).json({ error: 'Saisis une adresse e-mail valide.' });
  let connection;
  try {
    const rows = await pool.query('SELECT id, first_name FROM users WHERE email_normalized = ? AND email_verified_at IS NULL LIMIT 1', [email]);
    if (rows.length) {
      const account = rows[0];
      const verifyToken = token();
      connection = await pool.getConnection();
      await connection.beginTransaction();
      await connection.query("DELETE FROM auth_tokens WHERE user_id = ? AND purpose = 'email_verification'", [account.id]);
      await connection.query(
        'INSERT INTO auth_tokens (token_hash, user_id, purpose, expires_at) VALUES (?, ?, \'email_verification\', DATE_ADD(UTC_TIMESTAMP(), INTERVAL 24 HOUR))',
        [tokenHash(verifyToken), account.id],
      );
      const link = `${publicBaseUrl()}/api/auth/verify?token=${encodeURIComponent(verifyToken)}`;
      await sendMail({
        to: email,
        subject: 'Confirme ton adresse e-mail · Suivi heures',
        text: `Bonjour ${account.first_name},\n\nOuvre ce lien valable 24 heures, puis clique sur « Confirmer mon adresse » dans l’application :\n${link}\n\nSi tu n’as pas créé de compte, ignore ce message.`,
      });
      await connection.commit();
    }
    return res.json({ message: 'Si un compte non confirmé correspond à cette adresse, un nouvel e-mail vient d’être envoyé.' });
  } catch (error) {
    if (connection) await connection.rollback();
    if (error?.message === 'SMTP_NOT_CONFIGURED' || error?.message === 'PUBLIC_BASE_URL_NOT_CONFIGURED') {
      return res.status(503).json({ error: 'L’envoi des e-mails est momentanément indisponible. Réessaie plus tard.' });
    }
    next(error);
  } finally { connection?.release(); }
});

app.post('/api/auth/login', limitRequests('login', 10, 15 * 60 * 1000), async (req, res, next) => {
  const email = normalizeEmail(req.body?.email);
  const password = req.body?.password;
  if (!validEmail(email) || typeof password !== 'string' || password.length > 200) return res.status(400).json({ error: 'Adresse e-mail ou mot de passe invalide.' });
  let connection;
  try {
    const rows = await pool.query('SELECT id, first_name, last_name, email, password_salt, password_hash, email_verified_at FROM users WHERE email_normalized = ? LIMIT 1', [email]);
    if (!rows.length || !(await verifyPassword(password, rows[0].password_salt, rows[0].password_hash))) {
      return res.status(401).json({ error: 'Adresse e-mail ou mot de passe incorrect.' });
    }
    if (!rows[0].email_verified_at) return res.status(403).json({ error: 'Confirme ton adresse e-mail depuis le lien reçu avant de te connecter.' });
    connection = await pool.getConnection();
    await createSession(connection, rows[0].id, res);
    return res.json({ user: publicUser(rows[0]) });
  } catch (error) { next(error); }
  finally { connection?.release(); }
});

app.get('/api/auth/me', authenticatedUser, (req, res) => res.json({ user: req.user }));

app.post('/api/auth/logout', async (req, res, next) => {
  try {
    const raw = getCookie(req, 'suivi_session');
    if (raw) await pool.query('DELETE FROM auth_sessions WHERE token_hash = ?', [tokenHash(raw)]);
    clearSessionCookie(res);
    res.json({ message: 'Déconnecté.' });
  } catch (error) { next(error); }
});

app.post('/api/auth/password/forgot', limitRequests('forgot', 5, 60 * 60 * 1000), async (req, res, next) => {
  const email = normalizeEmail(req.body?.email);
  if (!validEmail(email)) return res.status(400).json({ error: 'Saisis une adresse e-mail valide.' });
  try {
    const rows = await pool.query('SELECT id, first_name FROM users WHERE email_normalized = ? AND email_verified_at IS NOT NULL LIMIT 1', [email]);
    if (rows.length) {
      const resetToken = token();
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        await connection.query("DELETE FROM auth_tokens WHERE user_id = ? AND purpose = 'password_reset'", [rows[0].id]);
        await connection.query(
          'INSERT INTO auth_tokens (token_hash, user_id, purpose, expires_at) VALUES (?, ?, \'password_reset\', DATE_ADD(UTC_TIMESTAMP(), INTERVAL 1 HOUR))',
          [tokenHash(resetToken), rows[0].id],
        );
        const link = `${publicBaseUrl()}/?resetToken=${encodeURIComponent(resetToken)}`;
        await sendMail({ to: email, subject: 'Réinitialise ton mot de passe · Suivi heures', text: `Bonjour ${rows[0].first_name},\n\nChoisis un nouveau mot de passe avec ce lien (valable une heure) :\n${link}\n\nSi tu n’as pas demandé ce lien, ignore ce message.` });
        await connection.commit();
      } catch (error) {
        await connection.rollback();
        if (error?.message !== 'SMTP_NOT_CONFIGURED' && error?.message !== 'PUBLIC_BASE_URL_NOT_CONFIGURED') throw error;
        console.error('Réinitialisation indisponible : la configuration mail manque.');
      } finally { connection.release(); }
    }
    return res.json({ message: 'Si un compte confirmé correspond à cette adresse, un lien de réinitialisation vient d’être envoyé.' });
  } catch (error) { next(error); }
});

app.post('/api/auth/password/reset', limitRequests('reset', 10, 60 * 60 * 1000), async (req, res, next) => {
  const value = typeof req.body?.token === 'string' ? req.body.token : '';
  const problem = passwordProblem(req.body?.password);
  if (!value) return res.status(400).json({ error: 'Le lien de réinitialisation est invalide ou a expiré.' });
  if (problem) return res.status(400).json({ error: problem });
  const { salt, hash } = await hashPassword(req.body.password);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const rows = await connection.query(
      "SELECT user_id FROM auth_tokens WHERE token_hash = ? AND purpose = 'password_reset' AND expires_at > UTC_TIMESTAMP() FOR UPDATE",
      [tokenHash(value)],
    );
    if (!rows.length) {
      await connection.rollback();
      return res.status(400).json({ error: 'Le lien de réinitialisation est invalide ou a expiré.' });
    }
    const userId = rows[0].user_id;
    await connection.query('UPDATE users SET password_salt = ?, password_hash = ? WHERE id = ?', [salt, hash, userId]);
    await connection.query('DELETE FROM auth_tokens WHERE user_id = ?', [userId]);
    await connection.query('DELETE FROM auth_sessions WHERE user_id = ?', [userId]);
    await connection.commit();
    clearSessionCookie(res);
    return res.json({ message: 'Mot de passe mis à jour. Tu peux te connecter.' });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally { connection.release(); }
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'Cette route API n’existe pas.' }));

if (isProduction) {
  app.use(express.static(publicDir, { index: false, maxAge: '1d' }));
  app.get('*splat', (_req, res, next) => {
    res.sendFile(path.join(publicDir, 'index.html'), (error) => { if (error) next(error); });
  });
}

app.use((error, _req, res, _next) => {
  console.error('Erreur serveur :', error?.code || error?.message || 'inconnue');
  if (res.headersSent) return;
  res.status(500).json({ error: 'Le service est momentanément indisponible. Réessaie plus tard.' });
});

const server = app.listen(port, '127.0.0.1', () => console.log(`Suivi heures API démarrée sur 127.0.0.1:${port}`));
async function shutdown() {
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
