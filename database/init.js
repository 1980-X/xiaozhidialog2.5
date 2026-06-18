const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const { TABLE_SCHEMAS, INDEXES, SCHEMA_VERSION } = require('./schema');
const { getCurrentDbVersion, recordMigration, runMigrations, createBackup } = require('./migration');

let db = null;
let dbPath = null;

function getDatabasePath() {
  const envPath = process.env.DATABASE_PATH;
  if (envPath) {
    return path.resolve(envPath);
  }
  return path.join(__dirname, '..', 'data', 'xiaozhi.db');
}

function ensureDirectoryExists(filePath) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function initializeDatabase(options = {}) {
  const { verbose = false, backup = false } = options;

  if (db) {
    return { success: true, message: 'Database already initialized', db };
  }

  dbPath = getDatabasePath();
  ensureDirectoryExists(dbPath);

  if (verbose) {
    console.log(`[Database] Initializing database at: ${dbPath}`);
  }

  if (backup && fs.existsSync(dbPath)) {
    const backupResult = createBackup(dbPath);
    if (backupResult.success && verbose) {
      console.log(`[Database] Backup created at: ${backupResult.path}`);
    }
  }

  db = new Database(dbPath);

  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('synchronous = NORMAL');

  if (verbose) {
    console.log('[Database] Creating tables...');
  }

  for (const [tableName, schema] of Object.entries(TABLE_SCHEMAS)) {
    try {
      db.exec(schema);
      if (verbose) {
        console.log(`[Database] Created table: ${tableName}`);
      }
    } catch (error) {
      console.error(`[Database] Error creating table ${tableName}:`, error.message);
      return { success: false, error: error.message };
    }
  }

  if (verbose) {
    console.log('[Database] Creating indexes...');
  }

  for (const indexSql of INDEXES) {
    try {
      db.exec(indexSql);
    } catch (error) {
      console.error('[Database] Error creating index:', error.message);
    }
  }

  const currentVersion = getCurrentDbVersion(db);

  if (currentVersion === 0) {
    recordMigration(db, SCHEMA_VERSION, 'Initial database creation');
    if (verbose) {
      console.log(`[Database] Recorded initial version: ${SCHEMA_VERSION}`);
    }
  } else {
    const migrationResult = runMigrations(db);
    if (!migrationResult.success) {
      console.error('[Database] Migration failed:', migrationResult.error);
      return { success: false, error: migrationResult.error };
    }
    if (verbose && migrationResult.migrated > 0) {
      console.log(`[Database] Migrated ${migrationResult.migrated} version(s)`);
    }
  }

  if (verbose) {
    console.log('[Database] Database initialized successfully');
  }

  return { success: true, db, path: dbPath };
}

function getDatabase() {
  if (!db) {
    const result = initializeDatabase();
    if (!result.success) {
      throw new Error(`Failed to initialize database: ${result.error}`);
    }
  }
  return db;
}

function closeDatabase() {
  if (db) {
    db.close();
    db = null;
    return { success: true, message: 'Database closed' };
  }
  return { success: true, message: 'Database was not open' };
}

function getDatabaseStats() {
  const database = getDatabase();

  const stats = {
    path: dbPath,
    tables: {}
  };

  const tables = database.prepare(`
    SELECT name FROM sqlite_master 
    WHERE type='table' AND name NOT LIKE 'sqlite_%'
    ORDER BY name
  `).all();

  for (const table of tables) {
    const count = database.prepare(`SELECT COUNT(*) as count FROM ${table.name}`).get();
    stats.tables[table.name] = count.count;
  }

  const dbVersion = database.prepare('SELECT MAX(version) as version FROM db_version').get();
  stats.version = dbVersion ? dbVersion.version : 0;

  if (dbPath && fs.existsSync(dbPath)) {
    const fileStats = fs.statSync(dbPath);
    stats.fileSize = fileStats.size;
    stats.lastModified = fileStats.mtime;
  }

  return stats;
}

function optimizeDatabase() {
  const database = getDatabase();

  database.pragma('optimize');
  database.exec('VACUUM');

  return { success: true, message: 'Database optimized' };
}

function checkDatabaseIntegrity() {
  const database = getDatabase();

  const result = database.pragma('integrity_check');

  if (result[0].integrity_check === 'ok') {
    return { success: true, message: 'Database integrity check passed' };
  }

  return {
    success: false,
    message: 'Database integrity check failed',
    details: result
  };
}

function resetDatabase(options = {}) {
  const { verbose = false, backup = true } = options;

  if (backup && dbPath && fs.existsSync(dbPath)) {
    const backupResult = createBackup(dbPath);
    if (verbose && backupResult.success) {
      console.log(`[Database] Backup created before reset: ${backupResult.path}`);
    }
  }

  closeDatabase();

  if (dbPath && fs.existsSync(dbPath)) {
    const walPath = dbPath + '-wal';
    const shmPath = dbPath + '-shm';

    fs.unlinkSync(dbPath);
    if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
    if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath);
  }

  return initializeDatabase({ verbose });
}

module.exports = {
  initializeDatabase,
  getDatabase,
  closeDatabase,
  getDatabasePath,
  getDatabaseStats,
  optimizeDatabase,
  checkDatabaseIntegrity,
  resetDatabase
};
