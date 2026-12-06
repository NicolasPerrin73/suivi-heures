import 'dotenv/config';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import mariadb from 'mariadb';
import nodemailer from 'nodemailer';
import { dateOffset, defaultWeekDays, summarizeWeek, weekHolidays } from './week-calculation.js';
import { timeToMinutes, validateWeekDays } from './work-schedule.js';
import { defaultSettings, validateCalculationSettings } from './calculation-settings.js';
import { mondayOfDate, summarizePeriod } from './period-comparison.js';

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
function parseWeekStart(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day || date.getUTCDay() !== 1) return null;
  return value;
}
function parseDateValue(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? value : null;
}
function nextSettingsMonday() {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  return dateOffset(today, 7 - weekday);
}

async function calculationSettingsAt(database, userId, date) {
  const [row] = await database.query(
    'SELECT settings FROM user_calculation_settings WHERE user_id = ? AND effective_from <= ? ORDER BY effective_from DESC LIMIT 1',
    [userId, date],
  );
  return row ? parseSavedSettings(row.settings) : defaultSettings;
}

function parseSavedSettings(value) {
  const saved = typeof value === 'string' ? JSON.parse(value) : value;
  return { ...defaultSettings, ...saved, firstTierMinutes: saved.firstTierMinutes ?? defaultSettings.firstTierMinutes };
}
const absenceTypes = new Set(['paid_leave', 'rtt', 'sick_leave', 'work_accident', 'family_leave', 'training', 'other']);
function validateAbsence(value) {
  const startDate = parseDateValue(value?.startDate);
  const endDate = parseDateValue(value?.endDate);
  if (!startDate || !endDate || startDate > endDate) throw new Error('Vérifie les dates de début et de fin de l’absence.');
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  const dayCount = Math.round((end - start) / 86400000) + 1;
  if (dayCount > 366) throw new Error('Une absence ne peut pas dépasser 366 jours.');
  if (!absenceTypes.has(value?.type)) throw new Error('Choisis un motif d’absence valide.');
  if (!['full_day', 'half_day', 'hourly'].includes(value?.durationType)) throw new Error('Choisis une durée d’absence valide.');
  const halfDay = value.durationType === 'half_day' ? value.halfDay : null;
  if (value.durationType === 'half_day' && !['morning', 'afternoon'].includes(halfDay)) throw new Error('Choisis matin ou après-midi.');
  let startTime = null;
  let endTime = null;
  if (value.durationType === 'hourly') {
    const startMinutes = timeToMinutes(value.startTime);
    const endMinutes = timeToMinutes(value.endTime);
    if (startMinutes === null || endMinutes === null || endMinutes <= startMinutes) throw new Error('Vérifie les heures de début et de fin de l’absence.');
    startTime = value.startTime;
    endTime = value.endTime;
  }
  return {
    startDate,
    endDate,
    dayCount,
    type: value.type,
    durationType: value.durationType,
    halfDay,
    startTime,
    endTime,
    comment: cleanText(value.comment, 500) || null,
  };
}
function formatAbsence(row) {
  const dateValue = row.absence_date instanceof Date
    ? `${row.absence_date.getFullYear()}-${String(row.absence_date.getMonth() + 1).padStart(2, '0')}-${String(row.absence_date.getDate()).padStart(2, '0')}`
    : String(row.absence_date).slice(0, 10);
  return {
    date: dateValue,
    type: row.absence_type,
    durationType: row.duration_type,
    halfDay: row.half_day,
    startTime: row.start_time ? String(row.start_time).slice(0, 5) : null,
    endTime: row.end_time ? String(row.end_time).slice(0, 5) : null,
    comment: row.comment || '',
  };
}
function formatWeekDay(row) {
  const formatTime = (value) => value ? String(value).slice(0, 5) : null;
  return {
    weekday: Number(row.weekday),
    type: row.day_type || row.type,
    start: formatTime(row.start_time ?? row.start),
    breakStart: formatTime(row.break_start ?? row.breakStart),
    breakEnd: formatTime(row.break_end ?? row.breakEnd),
    end: formatTime(row.end_time ?? row.end),
    minutes: Number(row.worked_minutes ?? row.minutes ?? 0),
  };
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
    res.json({ status: 'ok', version: '1.0.0' });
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
    await connection.query('UPDATE users SET email_verified_at = COALESCE(email_verified_at, UTC_TIMESTAMP()) WHERE id = ?', [account.id]);
    await connection.query('DELETE FROM auth_tokens WHERE token_hash = ?', [tokenHash(value)]);
    await createSession(connection, account.id, res);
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

app.get('/api/absences', authenticatedUser, async (req, res, next) => {
  const from = parseDateValue(req.query.from);
  const to = parseDateValue(req.query.to);
  if (!from || !to || from > to) return res.status(400).json({ error: 'Saisis une période d’absence valide.' });
  const days = Math.round((new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 86400000);
  if (days > 366) return res.status(400).json({ error: 'La période demandée ne peut pas dépasser 366 jours.' });
  try {
    const rows = await pool.query(
      'SELECT absence_date, absence_type, duration_type, half_day, start_time, end_time, comment FROM user_absences WHERE user_id = ? AND absence_type <> \'unworked_holiday\' AND absence_date BETWEEN ? AND ? ORDER BY absence_date',
      [req.user.id, from, to],
    );
    return res.json({ absences: rows.map(formatAbsence) });
  } catch (error) { next(error); }
});

app.post('/api/absences', authenticatedUser, limitRequests('absence-save', 30, 60 * 60 * 1000), async (req, res, next) => {
  let absence;
  try { absence = validateAbsence(req.body); }
  catch (error) { return res.status(400).json({ error: error.message }); }
  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    const date = new Date(`${absence.startDate}T00:00:00Z`);
    for (let index = 0; index < absence.dayCount; index += 1) {
      const absenceDate = date.toISOString().slice(0, 10);
      await connection.query(
        `INSERT INTO user_absences (user_id, absence_date, absence_type, duration_type, half_day, start_time, end_time, comment)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE absence_type = VALUES(absence_type), duration_type = VALUES(duration_type), half_day = VALUES(half_day), start_time = VALUES(start_time), end_time = VALUES(end_time), comment = VALUES(comment)`,
        [req.user.id, absenceDate, absence.type, absence.durationType, absence.halfDay, absence.startTime, absence.endTime, absence.comment],
      );
      date.setUTCDate(date.getUTCDate() + 1);
    }
    await connection.commit();
    const rows = await pool.query(
      'SELECT absence_date, absence_type, duration_type, half_day, start_time, end_time, comment FROM user_absences WHERE user_id = ? AND absence_type <> \'unworked_holiday\' AND absence_date BETWEEN ? AND ? ORDER BY absence_date',
      [req.user.id, absence.startDate, absence.endDate],
    );
    return res.status(201).json({ absences: rows.map(formatAbsence) });
  } catch (error) {
    if (connection) await connection.rollback();
    next(error);
  } finally { connection?.release(); }
});

app.delete('/api/absences/:date', authenticatedUser, async (req, res, next) => {
  const date = parseDateValue(req.params.date);
  if (!date) return res.status(400).json({ error: 'La date de l’absence est invalide.' });
  try {
    await pool.query('DELETE FROM user_absences WHERE user_id = ? AND absence_date = ?', [req.user.id, date]);
    return res.json({ date, deleted: true });
  } catch (error) { next(error); }
});

app.get('/api/settings', authenticatedUser, async (req, res, next) => {
  const effectiveFrom = req.query.from === undefined ? nextSettingsMonday() : parseWeekStart(req.query.from);
  if (!effectiveFrom) return res.status(400).json({ error: 'Choisis un lundi comme date d’effet.' });
  try {
    const settings = await calculationSettingsAt(pool, req.user.id, effectiveFrom);
    return res.json({ effectiveFrom, earliestDate: nextSettingsMonday(), settings });
  } catch (error) { next(error); }
});

app.put('/api/settings', authenticatedUser, async (req, res, next) => {
  const effectiveFrom = parseWeekStart(req.body?.effectiveFrom);
  if (!effectiveFrom || effectiveFrom < nextSettingsMonday()) {
    return res.status(400).json({ error: 'Choisis une date d’effet à partir du lundi de la semaine prochaine.' });
  }
  let settings;
  try { settings = validateCalculationSettings(req.body?.settings); }
  catch (error) { return res.status(400).json({ error: error.message }); }
  try {
    await pool.query(
      'INSERT INTO user_calculation_settings (user_id, effective_from, settings) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE settings = VALUES(settings)',
      [req.user.id, effectiveFrom, JSON.stringify(settings)],
    );
    return res.json({ effectiveFrom, earliestDate: nextSettingsMonday(), settings });
  } catch (error) { next(error); }
});

app.get('/api/weeks', authenticatedUser, async (req, res, next) => {
  const weekStart = parseWeekStart(req.query.weekStart);
  if (!weekStart) return res.status(400).json({ error: 'La date de début doit correspondre à un lundi.' });
  try {
    const settings = await calculationSettingsAt(pool, req.user.id, weekStart);
    const absenceRows = await pool.query(
      'SELECT absence_date, absence_type, duration_type, half_day, start_time, end_time, comment FROM user_absences WHERE user_id = ? AND absence_type <> \'unworked_holiday\' AND absence_date BETWEEN ? AND DATE_ADD(?, INTERVAL 6 DAY) ORDER BY absence_date',
      [req.user.id, weekStart, weekStart],
    );
    const absences = absenceRows.map(formatAbsence);
    const fullDayAbsenceDates = new Set(absences.filter((absence) => absence.durationType === 'full_day').map((absence) => absence.date));
    const applyFullDayAbsences = (days) => days.map((day) => fullDayAbsenceDates.has(dateOffset(weekStart, day.weekday))
      ? { ...day, type: 'rest', start: null, breakStart: null, breakEnd: null, end: null, minutes: 0 }
      : day);
    const entries = await pool.query(
      'SELECT id, validated_at FROM weekly_entries WHERE user_id = ? AND week_start = ? LIMIT 1',
      [req.user.id, weekStart],
    );
    if (!entries.length) {
      return res.json({ weekStart, validated: false, validatedAt: null, ...summarizeWeek(weekStart, [], [], settings), days: applyFullDayAbsences(defaultWeekDays(weekStart, settings)), absences, holidays: weekHolidays(weekStart) });
    }
    const entry = entries[0];
    const rows = await pool.query(
      'SELECT weekday, day_type, start_time, break_start, break_end, end_time, worked_minutes FROM weekly_entry_days WHERE weekly_entry_id = ? ORDER BY weekday',
      [entry.id],
    );
    const rawDays = rows.map(formatWeekDay);
    const hasBlockedWork = rawDays.some((day) => day.type === 'work' && fullDayAbsenceDates.has(dateOffset(weekStart, day.weekday)));
    const days = applyFullDayAbsences(rawDays);
    return res.json({
      weekStart,
      validated: !hasBlockedWork,
      validatedAt: entry.validated_at,
      ...summarizeWeek(weekStart, hasBlockedWork ? [] : days, hasBlockedWork ? [] : absences, settings),
      days,
      absences,
      holidays: weekHolidays(weekStart),
    });
  } catch (error) { next(error); }
});

app.put('/api/weeks/:weekStart', authenticatedUser, limitRequests('week-save', 30, 60 * 60 * 1000), async (req, res, next) => {
  const weekStart = parseWeekStart(req.params.weekStart);
  if (!weekStart) return res.status(400).json({ error: 'La date de début doit correspondre à un lundi.' });
  let days;
  try { days = validateWeekDays(req.body?.days); }
  catch (error) { return res.status(400).json({ error: error.message }); }
  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    const fullDayRows = await connection.query(
      'SELECT absence_date, absence_type, duration_type, half_day, start_time, end_time, comment FROM user_absences WHERE user_id = ? AND absence_type <> \'unworked_holiday\' AND absence_date BETWEEN ? AND DATE_ADD(?, INTERVAL 6 DAY)',
      [req.user.id, weekStart, weekStart],
    );
    const saveAbsences = fullDayRows.map(formatAbsence);
    const fullDayAbsenceDates = new Set(saveAbsences.filter((absence) => absence.durationType === 'full_day').map((absence) => absence.date));
    if (days.some((day) => day.type === 'work' && fullDayAbsenceDates.has(dateOffset(weekStart, day.weekday)))) {
      await connection.rollback();
      return res.status(409).json({ error: 'Cette journée est enregistrée en absence complète. Retire l’absence ou choisis une durée partielle avant d’ajouter des heures.' });
    }
    const settings = await calculationSettingsAt(connection, req.user.id, weekStart);
    const summary = summarizeWeek(weekStart, days, saveAbsences, settings);
    await connection.query(
      `INSERT INTO weekly_entries (user_id, week_start, total_minutes, validated_at)
       VALUES (?, ?, ?, UTC_TIMESTAMP())
       ON DUPLICATE KEY UPDATE total_minutes = VALUES(total_minutes), validated_at = UTC_TIMESTAMP()`,
      [req.user.id, weekStart, summary.workedMinutes],
    );
    const entries = await connection.query('SELECT id FROM weekly_entries WHERE user_id = ? AND week_start = ? FOR UPDATE', [req.user.id, weekStart]);
    const entryId = entries[0]?.id;
    if (!entryId) throw new Error('Impossible de retrouver la semaine enregistrée.');
    await connection.query('DELETE FROM weekly_entry_days WHERE weekly_entry_id = ?', [entryId]);
    for (const day of days) {
      await connection.query(
        `INSERT INTO weekly_entry_days (weekly_entry_id, weekday, day_type, start_time, break_start, break_end, end_time, worked_minutes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [entryId, day.weekday, day.type, day.start, day.breakStart, day.breakEnd, day.end, day.minutes],
      );
    }
    await connection.commit();
    return res.json({
      weekStart,
      validated: true,
      ...summary,
      days,
      absences: saveAbsences,
      holidays: weekHolidays(weekStart),
    });
  } catch (error) {
    if (connection) await connection.rollback();
    next(error);
  } finally { connection?.release(); }
});

async function comparisonHistory(database, userId) {
  const rows = await database.query(
    `SELECT CAST(period_start AS CHAR) AS periodStart, CAST(period_end AS CHAR) AS periodEnd,
            NULLIF(payslip_month, '') AS payslipMonth, JSON_REMOVE(result, '$.detail') AS result
     FROM user_period_comparisons WHERE user_id = ?
     ORDER BY compared_at DESC, period_end DESC, period_start DESC, payslip_month DESC LIMIT 12`,
    [userId],
  );
  return rows.map(({ result, ...period }) => ({
    ...period,
    result: typeof result === 'string' ? JSON.parse(result) : result,
  }));
}

app.get('/api/comparisons', authenticatedUser, async (req, res, next) => {
  try { return res.json({ history: await comparisonHistory(pool, req.user.id) }); }
  catch (error) { next(error); }
});

app.post('/api/comparisons', authenticatedUser, limitRequests('period-comparison', 60, 60 * 1000), async (req, res, next) => {
  const from = parseDateValue(req.body?.from);
  const to = parseDateValue(req.body?.to);
  const payslipMonth = req.body?.payslipMonth ?? '';
  if (!from || !to || from > to) return res.status(400).json({ error: 'Choisis une date de début et une date de fin dans le bon ordre.' });
  if (typeof payslipMonth !== 'string' || (payslipMonth !== '' && !parseDateValue(`${payslipMonth}-01`))) {
    return res.status(400).json({ error: 'Le mois du bulletin est invalide.' });
  }
  const userId = req.user.id;
  const firstMonday = mondayOfDate(from);
  // Une plage du dimanche précédent peut se poursuivre après minuit le lundi.
  const firstLoadedMonday = firstMonday === from ? dateOffset(firstMonday, -7) : firstMonday;
  const lastMonday = mondayOfDate(to);
  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    const rows = await connection.query(
      `SELECT CAST(w.week_start AS CHAR) AS week_start, d.weekday, d.day_type,
              d.start_time, d.break_start, d.break_end, d.end_time, d.worked_minutes
       FROM weekly_entries AS w JOIN weekly_entry_days AS d ON d.weekly_entry_id = w.id
       WHERE w.user_id = ? AND w.week_start BETWEEN ? AND ?
       ORDER BY w.week_start, d.weekday`,
      [userId, firstLoadedMonday, lastMonday],
    );
    const absenceRows = await connection.query(
      `SELECT absence_date, absence_type, duration_type, half_day, start_time, end_time, comment
       FROM user_absences WHERE user_id = ? AND absence_type <> 'unworked_holiday'
       AND absence_date BETWEEN ? AND ?`,
      [userId, firstLoadedMonday, dateOffset(lastMonday, 6)],
    );
    const settingsRows = await connection.query(
      `SELECT CAST(effective_from AS CHAR) AS effective_from, settings
       FROM user_calculation_settings WHERE user_id = ? AND effective_from <= ? ORDER BY effective_from`,
      [userId, lastMonday],
    );
    const weeks = new Map();
    for (const row of rows) {
      if (!weeks.has(row.week_start)) weeks.set(row.week_start, { weekStart: row.week_start, days: [], absences: [] });
      weeks.get(row.week_start).days.push(formatWeekDay(row));
    }
    for (const row of absenceRows) {
      const absence = formatAbsence(row);
      weeks.get(mondayOfDate(absence.date))?.absences.push(absence);
    }
    let activeSettings = defaultSettings;
    let settingsIndex = 0;
    for (const week of weeks.values()) {
      while (settingsIndex < settingsRows.length && settingsRows[settingsIndex].effective_from <= week.weekStart) {
        activeSettings = parseSavedSettings(settingsRows[settingsIndex].settings);
        settingsIndex += 1;
      }
      week.settings = activeSettings;
    }
    const report = summarizePeriod(from, to, weeks.values());
    const { totalMinutes, rateBreakdown, unallocatedMinutes, missingWeeks } = report;
    await connection.query(
      `INSERT INTO user_period_comparisons (user_id, period_start, period_end, payslip_month, result)
       VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE result = VALUES(result), compared_at = UTC_TIMESTAMP(6)`,
      [userId, from, to, payslipMonth, JSON.stringify({ totalMinutes, rateBreakdown, unallocatedMinutes, missingWeeks })],
    );
    const history = await comparisonHistory(connection, userId);
    await connection.commit();
    return res.json({ report, history });
  } catch (error) {
    if (connection) await connection.rollback();
    next(error);
  } finally { connection?.release(); }
});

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
