import 'dotenv/config';
import crypto from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mariadb from 'mariadb';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const migrationsDir = path.join(root, 'database', 'migrations');
const required = ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME'];
const missing = required.filter((name) => !process.env[name]);
let currentMigration = '';

function statementsFrom(sql) {
  const statements = [];
  let current = '';
  let quote = '';
  let lineComment = false;
  let blockComment = false;

  for (let index = 0; index < sql.length; index += 1) {
    const character = sql[index];
    const next = sql[index + 1];

    if (lineComment) {
      current += character;
      if (character === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      current += character;
      if (character === '*' && next === '/') {
        current += next;
        index += 1;
        blockComment = false;
      }
      continue;
    }
    if (quote) {
      current += character;
      if (character === '\\' && next) {
        current += next;
        index += 1;
      } else if (character === quote) {
        if (next === quote) {
          current += next;
          index += 1;
        } else quote = '';
      }
      continue;
    }
    if (character === '-' && next === '-' && /\s/.test(sql[index + 2] || ' ')) {
      current += character + next;
      index += 1;
      lineComment = true;
      continue;
    }
    if (character === '#') {
      current += character;
      lineComment = true;
      continue;
    }
    if (character === '/' && next === '*') {
      current += character + next;
      index += 1;
      blockComment = true;
      continue;
    }
    if (character === "'" || character === '"' || character === '`') {
      quote = character;
      current += character;
      continue;
    }
    if (character === ';') {
      if (current.trim()) statements.push(current.trim());
      current = '';
      continue;
    }
    current += character;
  }

  if (quote || blockComment) throw new Error('SQL invalide : chaîne ou commentaire non terminé.');
  if (current.trim()) statements.push(current.trim());
  return statements;
}

async function run() {
  if (missing.length) throw new Error(`Configuration absente : ${missing.join(', ')}.`);

  const pool = mariadb.createPool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    connectionLimit: 1,
    timezone: 'Z',
  });
  let connection;
  let lockAcquired = false;
  const lockName = 'suivi_heures_schema_migrations';

  try {
    connection = await pool.getConnection();
    const selected = await connection.query('SELECT DATABASE() AS database_name');
    const databaseName = selected[0]?.database_name;
    if (!databaseName || databaseName !== process.env.DB_NAME) {
      throw new Error('La base sélectionnée ne correspond pas à DB_NAME.');
    }
    console.info(`Cible des migrations : ${process.env.DB_HOST}:${process.env.DB_PORT || 3306}/${databaseName}`);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        migration VARCHAR(190) NOT NULL,
        checksum CHAR(64) NOT NULL,
        applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (migration)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    const lockRows = await connection.query('SELECT GET_LOCK(?, 30) AS acquired', [lockName]);
    lockAcquired = Number(lockRows[0]?.acquired) === 1;
    if (!lockAcquired) throw new Error('Impossible d’obtenir le verrou des migrations.');

    const files = (await readdir(migrationsDir))
      .filter((name) => /^\d+_[a-z0-9_-]+\.sql$/i.test(name))
      .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));

    for (const name of files) {
      currentMigration = name;
      const contents = await readFile(path.join(migrationsDir, name), 'utf8');
      const checksum = crypto.createHash('sha256').update(contents.replace(/\r\n/g, '\n')).digest('hex');
      const prior = await connection.query('SELECT checksum FROM schema_migrations WHERE migration = ? LIMIT 1', [name]);
      if (prior.length) {
        if (prior[0].checksum !== checksum) throw new Error(`L’empreinte de ${name} a changé après son application.`);
        console.info(`Déjà appliquée : ${name}`);
        continue;
      }

      const statements = statementsFrom(contents);
      if (!statements.length) throw new Error(`Migration vide : ${name}.`);
      for (const statement of statements) await connection.query(statement);
      await connection.query('INSERT INTO schema_migrations (migration, checksum) VALUES (?, ?)', [name, checksum]);
      console.info(`Appliquée : ${name}`);
    }
    console.info('Migrations appliquées avec succès.');
  } finally {
    if (connection && lockAcquired) {
      try { await connection.query('SELECT RELEASE_LOCK(?)', [lockName]); } catch { /* La fermeture libère aussi le verrou. */ }
    }
    connection?.release();
    await pool.end();
  }
}

run().catch((error) => {
  const code = error?.code ? ` (${error.code})` : '';
  const migration = currentMigration ? ` ${currentMigration}` : '';
  console.error(`Échec des migrations${migration}${code}. Vérifie la cible, les droits et le journal du projet.`);
  process.exitCode = 1;
});
