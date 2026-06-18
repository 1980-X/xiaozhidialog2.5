const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { getDatabase, getDatabasePath } = require('./init');
const AgentDAO = require('./agent-dao');
const { TopicDAO, RecordDAO } = require('./chat-dao');
const AnalysisDAO = require('./analysis-dao');
const SessionDAO = require('./session-dao');
const SyncLogDAO = require('./sync-log-dao');

const DATA_DIR = path.join(__dirname, '..', 'data');
const SESSION_DIR = path.join(__dirname, '..', 'session');
const MIGRATION_LOG_FILE = path.join(__dirname, '..', 'logs', 'migration.log');
const MIGRATION_STATE_FILE = path.join(__dirname, '..', 'data', '.migration-state.json');

const MIGRATION_STATE = {
  version: 1,
  migratedFiles: {},
  lastRun: null,
  status: 'idle'
};

function ensureLogDirectory() {
  const logDir = path.dirname(MIGRATION_LOG_FILE);
  if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
  }
}

function log(message, level = 'info') {
  ensureLogDirectory();
  const timestamp = new Date().toISOString();
  const logLine = `[${timestamp}] [${level.toUpperCase()}] ${message}\n`;
  fs.appendFileSync(MIGRATION_LOG_FILE, logLine, 'utf8');
  console.log(`[Migration] ${message}`);
}

function loadMigrationState() {
  try {
    if (fs.existsSync(MIGRATION_STATE_FILE)) {
      const content = fs.readFileSync(MIGRATION_STATE_FILE, 'utf8');
      return JSON.parse(content);
    }
  } catch (error) {
    log(`Failed to load migration state: ${error.message}`, 'warn');
  }
  return { ...MIGRATION_STATE };
}

function saveMigrationState(state) {
  try {
    const dir = path.dirname(MIGRATION_STATE_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(MIGRATION_STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
  } catch (error) {
    log(`Failed to save migration state: ${error.message}`, 'error');
  }
}

function getFileHash(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    return crypto.createHash('md5').update(content).digest('hex');
  } catch (error) {
    return null;
  }
}

function scanDataFiles() {
  const result = {
    agentFiles: [],
    analysisFiles: [],
    sessionFile: null,
    errors: []
  };

  if (!fs.existsSync(DATA_DIR)) {
    result.errors.push(`Data directory not found: ${DATA_DIR}`);
    return result;
  }

  const files = fs.readdirSync(DATA_DIR);
  const agentFilePattern = /^agent\d+(_\d{4}-\d{2}-\d{2}T[\d-]+Z)?\.json$/;
  const latestFilePattern = /^agent\d+_latest\.json$/;

  for (const file of files) {
    const filePath = path.join(DATA_DIR, file);
    const stat = fs.statSync(filePath);

    if (!stat.isFile()) continue;

    if (agentFilePattern.test(file) || latestFilePattern.test(file)) {
      result.agentFiles.push({
        path: filePath,
        filename: file,
        size: stat.size,
        modified: stat.mtime.toISOString()
      });
    }
  }

  const analysisDir = path.join(DATA_DIR, 'analysis');
  if (fs.existsSync(analysisDir)) {
    const analysisFiles = fs.readdirSync(analysisDir);
    const analysisFilePattern = /^analysis(-agent\d+)?(-\d{4}-\d{2}-\d{2}T[\d-]+Z|-latest)?\.json$/;

    for (const file of analysisFiles) {
      const filePath = path.join(analysisDir, file);
      const stat = fs.statSync(filePath);

      if (!stat.isFile()) continue;

      if (analysisFilePattern.test(file)) {
        result.analysisFiles.push({
          path: filePath,
          filename: file,
          size: stat.size,
          modified: stat.mtime.toISOString()
        });
      }
    }
  }

  const sessionFile = path.join(SESSION_DIR, 'session.json');
  if (fs.existsSync(sessionFile)) {
    const stat = fs.statSync(sessionFile);
    result.sessionFile = {
      path: sessionFile,
      filename: 'session.json',
      size: stat.size,
      modified: stat.mtime.toISOString()
    };
  }

  result.agentFiles.sort((a, b) => a.filename.localeCompare(b.filename));
  result.analysisFiles.sort((a, b) => a.filename.localeCompare(b.filename));

  log(`Scanned ${result.agentFiles.length} agent files, ${result.analysisFiles.length} analysis files, session file: ${result.sessionFile ? 'found' : 'not found'}`);

  return result;
}

function parseAgentId(filename) {
  const match = filename.match(/^(agent\d+)/);
  return match ? match[1] : null;
}

function migrateAgentData(filePath, options = {}) {
  const { force = false, state = null } = options;
  const filename = path.basename(filePath);
  const fileHash = getFileHash(filePath);

  if (!force && state && state.migratedFiles[filePath]) {
    const existingHash = state.migratedFiles[filePath].hash;
    if (existingHash === fileHash) {
      log(`Skipping ${filename} - already migrated (hash match)`);
      return {
        success: true,
        skipped: true,
        reason: 'already_migrated',
        filename
      };
    }
  }

  const result = {
    success: false,
    filename,
    agentId: null,
    topicsCount: 0,
    recordsCount: 0,
    errors: []
  };

  try {
    const content = fs.readFileSync(filePath, 'utf8');
    const data = JSON.parse(content);

    if (data.message && data.message.includes('没有聊天记录')) {
      result.success = true;
      result.skipped = true;
      result.reason = 'no_chat_records';
      log(`No chat records in ${filename}`);
      return result;
    }

    if (!Array.isArray(data)) {
      result.errors.push('Invalid data format - expected array');
      return result;
    }

    const agentId = parseAgentId(filename);
    if (!agentId) {
      result.errors.push('Could not parse agent ID from filename');
      return result;
    }

    result.agentId = agentId;

    if (!AgentDAO.exists(agentId)) {
      AgentDAO.create({
        agent_id: agentId,
        name: agentId,
        description: `Migrated from ${filename}`
      });
      log(`Created agent: ${agentId}`);
    }

    const db = getDatabase();
    const insertTopic = db.transaction((topics) => {
      for (const topic of topics) {
        const topicId = `${agentId}-topic-${topic.id || Date.now()}`;
        const existingTopic = TopicDAO.findByAgentAndTopicId(agentId, topicId);

        if (!existingTopic) {
          TopicDAO.create({
            agent_id: agentId,
            topic_id: topicId,
            title: topic.topic || null,
            created_at: topic.time || topic.extractedAt || new Date().toISOString()
          });
        }

        result.topicsCount++;

        if (topic.conversations && Array.isArray(topic.conversations)) {
          for (const conversation of topic.conversations) {
            if (conversation.messages && Array.isArray(conversation.messages)) {
              for (const message of conversation.messages) {
                const role = message.role === 'User' ? 'user' : 'assistant';
                const content = message.content || '';
                const timestamp = conversation.time || topic.time || new Date().toISOString();

                RecordDAO.create({
                  agent_id: agentId,
                  topic_id: topicId,
                  role: role,
                  content: content,
                  timestamp: timestamp
                });

                result.recordsCount++;
              }
            }
          }
        }
      }
    });

    insertTopic(data);

    result.success = true;
    log(`Migrated ${filename}: ${result.topicsCount} topics, ${result.recordsCount} records`);

  } catch (error) {
    result.errors.push(error.message);
    log(`Failed to migrate ${filename}: ${error.message}`, 'error');
  }

  return result;
}

function migrateAnalysisData(filePath, options = {}) {
  const { force = false, state = null } = options;
  const filename = path.basename(filePath);
  const fileHash = getFileHash(filePath);

  if (!force && state && state.migratedFiles[filePath]) {
    const existingHash = state.migratedFiles[filePath].hash;
    if (existingHash === fileHash) {
      log(`Skipping ${filename} - already migrated (hash match)`);
      return {
        success: true,
        skipped: true,
        reason: 'already_migrated',
        filename
      };
    }
  }

  const result = {
    success: false,
    filename,
    agentId: null,
    analysisCount: 0,
    errors: []
  };

  try {
    const content = fs.readFileSync(filePath, 'utf8');
    const data = JSON.parse(content);

    let agentId = data.agentName || data.agent_id;
    if (!agentId) {
      const match = filename.match(/analysis-(agent\d+)/);
      agentId = match ? match[1] : null;
    }

    if (!agentId) {
      result.errors.push('Could not determine agent ID');
      return result;
    }

    result.agentId = agentId;

    if (!AgentDAO.exists(agentId)) {
      AgentDAO.create({
        agent_id: agentId,
        name: agentId,
        description: `Created from analysis file ${filename}`
      });
      log(`Created agent: ${agentId}`);
    }

    const analysisData = data.analysis || data;
    const analyzedAt = data.analyzedAt || data.created_at || new Date().toISOString();

    AnalysisDAO.create({
      agent_id: agentId,
      analysis_type: 'psychology',
      result: JSON.stringify(analysisData),
      analyzed_at: analyzedAt,
      model_used: data.model_used || null
    });

    result.analysisCount = 1;
    result.success = true;
    log(`Migrated analysis ${filename} for agent ${agentId}`);

  } catch (error) {
    result.errors.push(error.message);
    log(`Failed to migrate analysis ${filename}: ${error.message}`, 'error');
  }

  return result;
}

function migrateSessionData(options = {}) {
  const { force = false, state = null } = options;
  const sessionFile = path.join(SESSION_DIR, 'session.json');

  if (!fs.existsSync(sessionFile)) {
    log('Session file not found');
    return {
      success: false,
      errors: ['Session file not found']
    };
  }

  const fileHash = getFileHash(sessionFile);
  if (!force && state && state.migratedFiles[sessionFile]) {
    const existingHash = state.migratedFiles[sessionFile].hash;
    if (existingHash === fileHash) {
      log('Session already migrated (hash match)');
      return {
        success: true,
        skipped: true,
        reason: 'already_migrated'
      };
    }
  }

  const result = {
    success: false,
    sessionCount: 0,
    errors: []
  };

  try {
    const content = fs.readFileSync(sessionFile, 'utf8');
    const data = JSON.parse(content);

    if (!data.username) {
      result.errors.push('No username in session data');
      return result;
    }

    const existingSessions = SessionDAO.findByUsername(data.username);
    const activeSession = existingSessions.find(s => s.status === 'active');

    if (activeSession && !force) {
      SessionDAO.updateById(activeSession.id, {
        cookies: JSON.stringify(data.cookies || []),
        local_storage: JSON.stringify(data.localStorage || {}),
        saved_at: data.savedAt || new Date().toISOString(),
        expires_at: data.expiresAt || null,
        status: 'active'
      });
      log(`Updated existing session for user: ${data.username}`);
    } else {
      SessionDAO.create({
        username: data.username,
        cookies: JSON.stringify(data.cookies || []),
        local_storage: JSON.stringify(data.localStorage || {}),
        saved_at: data.savedAt || new Date().toISOString(),
        expires_at: data.expiresAt || null,
        status: 'active'
      });
      log(`Created new session for user: ${data.username}`);
    }

    result.sessionCount = 1;
    result.success = true;

  } catch (error) {
    result.errors.push(error.message);
    log(`Failed to migrate session: ${error.message}`, 'error');
  }

  return result;
}

function runMigration(options = {}) {
  const { force = false, dryRun = false } = options;

  log('Starting data migration...');
  log(`Options: force=${force}, dryRun=${dryRun}`);

  const state = loadMigrationState();
  state.status = 'running';
  state.lastRun = new Date().toISOString();
  saveMigrationState(state);

  const results = {
    success: false,
    dryRun,
    startedAt: new Date().toISOString(),
    completedAt: null,
    agentFiles: {
      total: 0,
      migrated: 0,
      skipped: 0,
      failed: 0,
      details: []
    },
    analysisFiles: {
      total: 0,
      migrated: 0,
      skipped: 0,
      failed: 0,
      details: []
    },
    session: {
      migrated: false,
      details: null
    },
    errors: []
  };

  try {
    const scannedFiles = scanDataFiles();

    results.agentFiles.total = scannedFiles.agentFiles.length;
    results.analysisFiles.total = scannedFiles.analysisFiles.length;

    if (!dryRun) {
      for (const file of scannedFiles.agentFiles) {
        const migrateResult = migrateAgentData(file.path, { force, state });

        if (migrateResult.success) {
          if (migrateResult.skipped) {
            results.agentFiles.skipped++;
          } else {
            results.agentFiles.migrated++;
          }

          state.migratedFiles[file.path] = {
            hash: getFileHash(file.path),
            migratedAt: new Date().toISOString(),
            type: 'agent'
          };
        } else {
          results.agentFiles.failed++;
          results.errors.push(`Agent file ${file.filename}: ${migrateResult.errors.join(', ')}`);
        }

        results.agentFiles.details.push({
          file: file.filename,
          ...migrateResult
        });
      }

      for (const file of scannedFiles.analysisFiles) {
        const migrateResult = migrateAnalysisData(file.path, { force, state });

        if (migrateResult.success) {
          if (migrateResult.skipped) {
            results.analysisFiles.skipped++;
          } else {
            results.analysisFiles.migrated++;
          }

          state.migratedFiles[file.path] = {
            hash: getFileHash(file.path),
            migratedAt: new Date().toISOString(),
            type: 'analysis'
          };
        } else {
          results.analysisFiles.failed++;
          results.errors.push(`Analysis file ${file.filename}: ${migrateResult.errors.join(', ')}`);
        }

        results.analysisFiles.details.push({
          file: file.filename,
          ...migrateResult
        });
      }

      if (scannedFiles.sessionFile) {
        const sessionResult = migrateSessionData({ force, state });
        results.session.migrated = sessionResult.success;
        results.session.details = sessionResult;

        if (sessionResult.success && !sessionResult.skipped) {
          state.migratedFiles[scannedFiles.sessionFile.path] = {
            hash: getFileHash(scannedFiles.sessionFile.path),
            migratedAt: new Date().toISOString(),
            type: 'session'
          };
        }
      }

      state.status = 'completed';
      saveMigrationState(state);

      SyncLogDAO.create({
        sync_type: 'data_migration',
        status: results.errors.length === 0 ? 'success' : 'partial',
        agents_count: results.agentFiles.migrated,
        records_count: results.agentFiles.details.reduce((sum, d) => sum + (d.recordsCount || 0), 0),
        error_message: results.errors.length > 0 ? results.errors.join('; ') : null,
        started_at: results.startedAt,
        completed_at: new Date().toISOString()
      });
    }

    results.success = results.errors.length === 0;
    results.completedAt = new Date().toISOString();

    log(`Migration completed. Agent files: ${results.agentFiles.migrated} migrated, ${results.agentFiles.skipped} skipped, ${results.agentFiles.failed} failed`);
    log(`Analysis files: ${results.analysisFiles.migrated} migrated, ${results.analysisFiles.skipped} skipped, ${results.analysisFiles.failed} failed`);
    log(`Session: ${results.session.migrated ? 'migrated' : 'not migrated'}`);

  } catch (error) {
    results.success = false;
    results.errors.push(error.message);
    results.completedAt = new Date().toISOString();

    state.status = 'failed';
    saveMigrationState(state);

    log(`Migration failed: ${error.message}`, 'error');
  }

  return results;
}

function getMigrationStatus() {
  const state = loadMigrationState();
  const dbStats = {
    agents: 0,
    topics: 0,
    records: 0,
    analyses: 0,
    sessions: 0
  };

  try {
    const db = getDatabase();

    dbStats.agents = db.prepare('SELECT COUNT(*) as count FROM agents').get().count;
    dbStats.topics = db.prepare('SELECT COUNT(*) as count FROM chat_topics').get().count;
    dbStats.records = db.prepare('SELECT COUNT(*) as count FROM chat_records').get().count;
    dbStats.analyses = db.prepare('SELECT COUNT(*) as count FROM analysis_results').get().count;
    dbStats.sessions = db.prepare('SELECT COUNT(*) as count FROM sessions').get().count;
  } catch (error) {
    log(`Failed to get database stats: ${error.message}`, 'warn');
  }

  const scannedFiles = scanDataFiles();

  return {
    state: {
      version: state.version,
      lastRun: state.lastRun,
      status: state.status,
      migratedFilesCount: Object.keys(state.migratedFiles).length
    },
    database: dbStats,
    pendingFiles: {
      agents: scannedFiles.agentFiles.length,
      analysis: scannedFiles.analysisFiles.length,
      session: scannedFiles.sessionFile ? 1 : 0
    },
    scannedFiles
  };
}

function verifyMigration() {
  log('Verifying migration integrity...');

  const results = {
    success: true,
    checks: [],
    errors: []
  };

  try {
    const scannedFiles = scanDataFiles();
    const db = getDatabase();

    for (const file of scannedFiles.agentFiles) {
      const agentId = parseAgentId(file.filename);
      if (!agentId) continue;

      const agentExists = AgentDAO.exists(agentId);
      results.checks.push({
        type: 'agent',
        file: file.filename,
        agentId,
        exists: agentExists
      });

      if (!agentExists) {
        results.errors.push(`Agent ${agentId} not found in database (from ${file.filename})`);
      }
    }

    const recordCount = db.prepare('SELECT COUNT(*) as count FROM chat_records').get().count;
    const topicCount = db.prepare('SELECT COUNT(*) as count FROM chat_topics').get().count;

    results.checks.push({
      type: 'counts',
      records: recordCount,
      topics: topicCount
    });

    if (recordCount === 0 && scannedFiles.agentFiles.length > 0) {
      results.errors.push('No chat records found in database but agent files exist');
    }

    const analysisCount = db.prepare('SELECT COUNT(*) as count FROM analysis_results').get().count;
    results.checks.push({
      type: 'analysis',
      count: analysisCount
    });

    results.success = results.errors.length === 0;
    log(`Verification completed. Success: ${results.success}, Errors: ${results.errors.length}`);

  } catch (error) {
    results.success = false;
    results.errors.push(error.message);
    log(`Verification failed: ${error.message}`, 'error');
  }

  return results;
}

function resetMigrationState() {
  const state = { ...MIGRATION_STATE };
  saveMigrationState(state);
  log('Migration state reset');
  return { success: true, message: 'Migration state has been reset' };
}

module.exports = {
  scanDataFiles,
  migrateAgentData,
  migrateAnalysisData,
  migrateSessionData,
  runMigration,
  getMigrationStatus,
  verifyMigration,
  resetMigrationState,
  loadMigrationState,
  saveMigrationState
};
