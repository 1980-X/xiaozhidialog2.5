const { getDatabase } = require('./init');

function create(data) {
  const db = getDatabase();
  const stmt = db.prepare(`
    INSERT INTO sync_logs (sync_type, status, agents_count, records_count, error_message, started_at, completed_at)
    VALUES (@sync_type, @status, @agents_count, @records_count, @error_message, @started_at, @completed_at)
  `);
  const result = stmt.run({
    sync_type: data.sync_type,
    status: data.status,
    agents_count: data.agents_count || null,
    records_count: data.records_count || null,
    error_message: data.error_message || null,
    started_at: data.started_at || new Date().toISOString(),
    completed_at: data.completed_at || null
  });
  return { id: result.lastInsertRowid, ...data };
}

function findById(id) {
  const db = getDatabase();
  const stmt = db.prepare('SELECT * FROM sync_logs WHERE id = ?');
  return stmt.get(id);
}

function findByType(syncType, options = {}) {
  const db = getDatabase();
  const limit = options.limit || 100;
  const offset = options.offset || 0;
  const stmt = db.prepare(`
    SELECT * FROM sync_logs 
    WHERE sync_type = ? 
    ORDER BY started_at DESC 
    LIMIT ? OFFSET ?
  `);
  return stmt.all(syncType, limit, offset);
}

function findByStatus(status, options = {}) {
  const db = getDatabase();
  const limit = options.limit || 100;
  const offset = options.offset || 0;
  const stmt = db.prepare(`
    SELECT * FROM sync_logs 
    WHERE status = ? 
    ORDER BY started_at DESC 
    LIMIT ? OFFSET ?
  `);
  return stmt.all(status, limit, offset);
}

function findAll(options = {}) {
  const db = getDatabase();
  const limit = options.limit || 100;
  const offset = options.offset || 0;
  const stmt = db.prepare(`
    SELECT * FROM sync_logs 
    ORDER BY started_at DESC 
    LIMIT ? OFFSET ?
  `);
  return stmt.all(limit, offset);
}

function count(options = {}) {
  const db = getDatabase();
  if (options.sync_type) {
    const stmt = db.prepare('SELECT COUNT(*) as count FROM sync_logs WHERE sync_type = ?');
    return stmt.get(options.sync_type).count;
  }
  if (options.status) {
    const stmt = db.prepare('SELECT COUNT(*) as count FROM sync_logs WHERE status = ?');
    return stmt.get(options.status).count;
  }
  const stmt = db.prepare('SELECT COUNT(*) as count FROM sync_logs');
  return stmt.get().count;
}

function getLatestByType(syncType) {
  const db = getDatabase();
  const stmt = db.prepare(`
    SELECT * FROM sync_logs 
    WHERE sync_type = ? 
    ORDER BY started_at DESC 
    LIMIT 1
  `);
  return stmt.get(syncType);
}

function getLatestCompleted() {
  const db = getDatabase();
  const stmt = db.prepare(`
    SELECT * FROM sync_logs 
    WHERE status IN ('success', 'failed') AND sync_type = 'full_sync'
    ORDER BY completed_at DESC 
    LIMIT 1
  `);
  return stmt.get();
}

function getLatestSuccessful(syncType) {
  const db = getDatabase();
  const stmt = db.prepare(`
    SELECT * FROM sync_logs 
    WHERE sync_type = ? AND status = 'success' 
    ORDER BY started_at DESC 
    LIMIT 1
  `);
  return stmt.get(syncType);
}

function updateById(id, data) {
  const db = getDatabase();
  const fields = [];
  const values = { id };
  
  const allowedFields = ['status', 'agents_count', 'records_count', 'error_message', 'completed_at'];
  for (const field of allowedFields) {
    if (data[field] !== undefined) {
      fields.push(`${field} = @${field}`);
      values[field] = data[field];
    }
  }
  
  if (fields.length === 0) {
    return { changes: 0 };
  }
  
  const stmt = db.prepare(`UPDATE sync_logs SET ${fields.join(', ')} WHERE id = @id`);
  const result = stmt.run(values);
  return { changes: result.changes };
}

function markCompleted(id, data = {}) {
  return updateById(id, {
    status: 'success',
    completed_at: new Date().toISOString(),
    ...data
  });
}

function markFailed(id, errorMessage, data = {}) {
  return updateById(id, {
    status: 'failed',
    error_message: errorMessage,
    completed_at: new Date().toISOString(),
    ...data
  });
}

function deleteById(id) {
  const db = getDatabase();
  const stmt = db.prepare('DELETE FROM sync_logs WHERE id = ?');
  const result = stmt.run(id);
  return { changes: result.changes };
}

function deleteByType(syncType) {
  const db = getDatabase();
  const stmt = db.prepare('DELETE FROM sync_logs WHERE sync_type = ?');
  const result = stmt.run(syncType);
  return { changes: result.changes };
}

function deleteByStatus(status) {
  const db = getDatabase();
  const stmt = db.prepare('DELETE FROM sync_logs WHERE status = ?');
  const result = stmt.run(status);
  return { changes: result.changes };
}

function deleteOlderThan(date) {
  const db = getDatabase();
  const stmt = db.prepare('DELETE FROM sync_logs WHERE started_at < ?');
  const result = stmt.run(date);
  return { changes: result.changes };
}

function getSyncStats(options = {}) {
  const db = getDatabase();
  const days = options.days || 7;
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);
  
  const stmt = db.prepare(`
    SELECT 
      sync_type,
      COUNT(*) as total_count,
      SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) as success_count,
      SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed_count,
      SUM(CASE WHEN status = 'running' THEN 1 ELSE 0 END) as running_count,
      ROUND(AVG(agents_count)) as avg_agents,
      ROUND(AVG(records_count)) as avg_records,
      MAX(started_at) as last_sync
    FROM sync_logs 
    WHERE started_at >= ? 
    GROUP BY sync_type
  `);
  return stmt.all(startDate.toISOString());
}

function getRecentFailures(limit = 10) {
  const db = getDatabase();
  const stmt = db.prepare(`
    SELECT * FROM sync_logs 
    WHERE status = 'failed' 
    ORDER BY started_at DESC 
    LIMIT ?
  `);
  return stmt.all(limit);
}

function getRunningSyncs() {
  const db = getDatabase();
  const stmt = db.prepare(`
    SELECT * FROM sync_logs 
    WHERE status = 'running' 
    ORDER BY started_at ASC
  `);
  return stmt.all();
}

function cleanupStaleRunning() {
  const db = getDatabase();
  const stmt = db.prepare(`
    UPDATE sync_logs 
    SET status = 'failed', 
        error_message = '同步被中断（服务重启）', 
        completed_at = ?
    WHERE status = 'running'
  `);
  const result = stmt.run(new Date().toISOString());
  return { changes: result.changes };
}

function startSync(syncType) {
  return create({
    sync_type: syncType,
    status: 'running',
    started_at: new Date().toISOString()
  });
}

function getSyncDuration(id) {
  const db = getDatabase();
  const stmt = db.prepare(`
    SELECT 
      started_at,
      completed_at,
      (julianday(completed_at) - julianday(started_at)) * 86400 as duration_seconds
    FROM sync_logs 
    WHERE id = ?
  `);
  return stmt.get(id);
}

function batchCreate(logs) {
  const db = getDatabase();
  const stmt = db.prepare(`
    INSERT INTO sync_logs (sync_type, status, agents_count, records_count, error_message, started_at, completed_at)
    VALUES (@sync_type, @status, @agents_count, @records_count, @error_message, @started_at, @completed_at)
  `);
  const insertMany = db.transaction((items) => {
    const results = [];
    for (const item of items) {
      const result = stmt.run({
        sync_type: item.sync_type,
        status: item.status,
        agents_count: item.agents_count || null,
        records_count: item.records_count || null,
        error_message: item.error_message || null,
        started_at: item.started_at || new Date().toISOString(),
        completed_at: item.completed_at || null
      });
      results.push({ id: result.lastInsertRowid, ...item });
    }
    return results;
  });
  return insertMany(logs);
}

module.exports = {
  create,
  findById,
  findByType,
  findByStatus,
  findAll,
  count,
  getLatestByType,
  getLatestCompleted,
  getLatestSuccessful,
  updateById,
  markCompleted,
  markFailed,
  deleteById,
  deleteByType,
  deleteByStatus,
  deleteOlderThan,
  getSyncStats,
  getRecentFailures,
  getRunningSyncs,
  cleanupStaleRunning,
  startSync,
  getSyncDuration,
  batchCreate
};
