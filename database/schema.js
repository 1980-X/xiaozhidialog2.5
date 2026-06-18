const SCHEMA_VERSION = 3;

const TABLE_SCHEMAS = {
  sessions: `
    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL,
      cookies TEXT,
      local_storage TEXT,
      saved_at DATETIME NOT NULL,
      expires_at DATETIME,
      status TEXT DEFAULT 'active',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `,

  agents: `
    CREATE TABLE IF NOT EXISTS agents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      agent_id TEXT NOT NULL UNIQUE,
      username TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL,
      description TEXT,
      avatar_url TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `,

  chat_topics: `
    CREATE TABLE IF NOT EXISTS chat_topics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      agent_id TEXT NOT NULL,
      topic_id TEXT NOT NULL UNIQUE,
      title TEXT,
      created_at DATETIME,
      FOREIGN KEY (agent_id) REFERENCES agents(agent_id)
    )
  `,

  chat_records: `
    CREATE TABLE IF NOT EXISTS chat_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      agent_id TEXT NOT NULL,
      topic_id TEXT,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      timestamp DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (agent_id) REFERENCES agents(agent_id),
      FOREIGN KEY (topic_id) REFERENCES chat_topics(topic_id)
    )
  `,

  analysis_results: `
    CREATE TABLE IF NOT EXISTS analysis_results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      agent_id TEXT NOT NULL,
      analysis_type TEXT DEFAULT 'psychology',
      result TEXT NOT NULL,
      analyzed_at DATETIME NOT NULL,
      model_used TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (agent_id) REFERENCES agents(agent_id)
    )
  `,

  sync_logs: `
    CREATE TABLE IF NOT EXISTS sync_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sync_type TEXT NOT NULL,
      status TEXT NOT NULL,
      agents_count INTEGER,
      records_count INTEGER,
      error_message TEXT,
      started_at DATETIME NOT NULL,
      completed_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `,

  db_version: `
    CREATE TABLE IF NOT EXISTS db_version (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      version INTEGER NOT NULL,
      applied_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      description TEXT
    )
  `
};

const INDEXES = [
  'CREATE INDEX IF NOT EXISTS idx_sessions_username ON sessions(username)',
  'CREATE INDEX IF NOT EXISTS idx_sessions_status ON sessions(status)',
  'CREATE INDEX IF NOT EXISTS idx_agents_agent_id ON agents(agent_id)',
  'CREATE INDEX IF NOT EXISTS idx_chat_topics_agent_id ON chat_topics(agent_id)',
  'CREATE INDEX IF NOT EXISTS idx_chat_records_agent_id ON chat_records(agent_id)',
  'CREATE INDEX IF NOT EXISTS idx_chat_records_topic_id ON chat_records(topic_id)',
  'CREATE INDEX IF NOT EXISTS idx_chat_records_timestamp ON chat_records(timestamp)',
  'CREATE INDEX IF NOT EXISTS idx_analysis_results_agent_id ON analysis_results(agent_id)',
  'CREATE INDEX IF NOT EXISTS idx_analysis_results_analyzed_at ON analysis_results(analyzed_at)',
  'CREATE INDEX IF NOT EXISTS idx_sync_logs_started_at ON sync_logs(started_at)'
];

function getTableNames() {
  return Object.keys(TABLE_SCHEMAS);
}

function getTableSchema(tableName) {
  return TABLE_SCHEMAS[tableName];
}

function getAllSchemas() {
  return TABLE_SCHEMAS;
}

function getIndexes() {
  return INDEXES;
}

function getCurrentVersion() {
  return SCHEMA_VERSION;
}

module.exports = {
  SCHEMA_VERSION,
  TABLE_SCHEMAS,
  INDEXES,
  getTableNames,
  getTableSchema,
  getAllSchemas,
  getIndexes,
  getCurrentVersion
};
