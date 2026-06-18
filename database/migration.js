const path = require('path');
const fs = require('fs');
const { SCHEMA_VERSION } = require('./schema');

const MIGRATIONS = [
  {
    version: 1,
    description: 'Initial database schema with sessions, agents, chat_topics, chat_records, analysis_results, sync_logs tables',
    up: null,
    down: null
  },
  {
    version: 2,
    description: 'Add UNIQUE constraint to chat_topics.topic_id for proper foreign key reference',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS chat_topics_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          agent_id TEXT NOT NULL,
          topic_id TEXT NOT NULL UNIQUE,
          title TEXT,
          created_at DATETIME,
          FOREIGN KEY (agent_id) REFERENCES agents(agent_id)
        )
      `);
      
      db.exec(`
        INSERT INTO chat_topics_new (id, agent_id, topic_id, title, created_at)
        SELECT id, agent_id, topic_id, title, created_at FROM chat_topics
      `);
      
      db.exec('DROP TABLE chat_topics');
      db.exec('ALTER TABLE chat_topics_new RENAME TO chat_topics');
    },
    down: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS chat_topics_old (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          agent_id TEXT NOT NULL,
          topic_id TEXT NOT NULL,
          title TEXT,
          created_at DATETIME,
          FOREIGN KEY (agent_id) REFERENCES agents(agent_id),
          UNIQUE(agent_id, topic_id)
        )
      `);
      
      db.exec(`
        INSERT INTO chat_topics_old (id, agent_id, topic_id, title, created_at)
        SELECT id, agent_id, topic_id, title, created_at FROM chat_topics
      `);
      
      db.exec('DROP TABLE chat_topics');
      db.exec('ALTER TABLE chat_topics_old RENAME TO chat_topics');
    }
  },
  {
    version: 3,
    description: 'Add username column to agents table for multi-account support',
    up: (db) => {
      try {
        db.exec(`
          ALTER TABLE agents ADD COLUMN username TEXT NOT NULL DEFAULT ''
        `);
        console.log('Migration v3: Added username column to agents table');
      } catch (e) {
        if (e.message.includes('duplicate column')) {
          console.log('Migration v3: username column already exists, skipping');
        } else {
          throw e;
        }
      }
    },
    down: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS agents_old (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          agent_id TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          description TEXT,
          avatar_url TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `);
      
      db.exec(`
        INSERT INTO agents_old (id, agent_id, name, description, avatar_url, created_at, updated_at)
        SELECT id, agent_id, name, description, avatar_url, created_at, updated_at FROM agents
      `);
      
      db.exec('DROP TABLE agents');
      db.exec('ALTER TABLE agents_old RENAME TO agents');
    }
  }
];

function getMigrations() {
  return MIGRATIONS;
}

function getMigration(version) {
  return MIGRATIONS.find(m => m.version === version);
}

function getLatestVersion() {
  return MIGRATIONS[MIGRATIONS.length - 1].version;
}

function getCurrentDbVersion(db) {
  try {
    const tableCheck = db.prepare(`
      SELECT name FROM sqlite_master 
      WHERE type='table' AND name='db_version'
    `).get();

    if (!tableCheck) {
      return 0;
    }

    const result = db.prepare('SELECT MAX(version) as version FROM db_version').get();
    return result && result.version ? result.version : 0;
  } catch (error) {
    return 0;
  }
}

function recordMigration(db, version, description) {
  const stmt = db.prepare(`
    INSERT INTO db_version (version, description)
    VALUES (?, ?)
  `);
  stmt.run(version, description);
}

function needsMigration(db) {
  const currentVersion = getCurrentDbVersion(db);
  return currentVersion < SCHEMA_VERSION;
}

function getPendingMigrations(db) {
  const currentVersion = getCurrentDbVersion(db);
  return MIGRATIONS.filter(m => m.version > currentVersion);
}

function runMigrations(db) {
  const pendingMigrations = getPendingMigrations(db);

  if (pendingMigrations.length === 0) {
    return { success: true, migrated: 0, message: 'No pending migrations' };
  }

  const results = [];

  for (const migration of pendingMigrations) {
    try {
      if (migration.up) {
        migration.up(db);
      }

      recordMigration(db, migration.version, migration.description);

      results.push({
        version: migration.version,
        success: true,
        description: migration.description
      });
    } catch (error) {
      results.push({
        version: migration.version,
        success: false,
        error: error.message
      });

      return {
        success: false,
        migrated: results.filter(r => r.success).length,
        failedAt: migration.version,
        results,
        error: `Migration failed at version ${migration.version}: ${error.message}`
      };
    }
  }

  return {
    success: true,
    migrated: results.length,
    results,
    message: `Successfully migrated ${results.length} version(s)`
  };
}

function rollbackMigration(db, version) {
  const migration = getMigration(version);

  if (!migration) {
    return { success: false, error: `Migration version ${version} not found` };
  }

  if (!migration.down) {
    return { success: false, error: `No rollback script for version ${version}` };
  }

  try {
    migration.down(db);

    db.prepare('DELETE FROM db_version WHERE version = ?').run(version);

    return { success: true, message: `Rolled back migration ${version}` };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

function createBackup(dbPath) {
  const backupDir = path.join(path.dirname(dbPath), 'backups');

  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDir, `xiaozhi-backup-${timestamp}.db`);

  try {
    const { getDatabase } = require('./init');
    const db = getDatabase();
    db.pragma('wal_checkpoint(TRUNCATE)');
    db.backup(backupPath);
    return { success: true, path: backupPath };
  } catch (error) {
    if (fs.existsSync(dbPath)) {
      try {
        fs.copyFileSync(dbPath, backupPath);
        return { success: true, path: backupPath };
      } catch (copyError) {
        return { success: false, error: copyError.message };
      }
    }
    return { success: false, error: error.message };
  }
}

function listBackups(backupDir) {
  if (!fs.existsSync(backupDir)) {
    return [];
  }

  const files = fs.readdirSync(backupDir);
  return files
    .filter(f => f.startsWith('xiaozhi-backup-') && f.endsWith('.db'))
    .map(f => {
      const filePath = path.join(backupDir, f);
      const stats = fs.statSync(filePath);
      return {
        filename: f,
        path: filePath,
        size: stats.size,
        created: stats.birthtime
      };
    })
    .sort((a, b) => b.created - a.created);
}

function restoreBackup(dbPath, backupPath) {
  if (!fs.existsSync(backupPath)) {
    return { success: false, error: 'Backup file not found' };
  }

  try {
    const { closeDatabase, getDatabase } = require('./init');

    const db = getDatabase();
    try {
      db.pragma('wal_checkpoint(TRUNCATE)');
    } catch (e) {
      // ignore checkpoint errors
    }

    closeDatabase();

    const walPath = dbPath + '-wal';
    const shmPath = dbPath + '-shm';
    if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
    if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath);

    fs.copyFileSync(backupPath, dbPath);

    const { initializeDatabase } = require('./init');
    initializeDatabase();

    return { success: true, message: 'Database restored from backup' };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

module.exports = {
  MIGRATIONS,
  getMigrations,
  getMigration,
  getLatestVersion,
  getCurrentDbVersion,
  recordMigration,
  needsMigration,
  getPendingMigrations,
  runMigrations,
  rollbackMigration,
  createBackup,
  listBackups,
  restoreBackup
};
