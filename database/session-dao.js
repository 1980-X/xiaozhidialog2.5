const { getDatabase } = require('./init');

function create(data) {
  const db = getDatabase();
  const stmt = db.prepare(`
    INSERT INTO sessions (username, cookies, local_storage, saved_at, expires_at, status)
    VALUES (@username, @cookies, @local_storage, @saved_at, @expires_at, @status)
  `);
  const result = stmt.run({
    username: data.username,
    cookies: data.cookies || null,
    local_storage: data.local_storage || null,
    saved_at: data.saved_at || new Date().toISOString(),
    expires_at: data.expires_at || null,
    status: data.status || 'active'
  });
  return { id: result.lastInsertRowid, ...data };
}

function findById(id) {
  const db = getDatabase();
  const stmt = db.prepare('SELECT * FROM sessions WHERE id = ?');
  return stmt.get(id);
}

function findByUsername(username) {
  const db = getDatabase();
  const stmt = db.prepare('SELECT * FROM sessions WHERE username = ? ORDER BY saved_at DESC');
  return stmt.all(username);
}

function findActiveByUsername(username) {
  const db = getDatabase();
  const stmt = db.prepare(`
    SELECT * FROM sessions 
    WHERE username = ? AND status = 'active' 
    ORDER BY saved_at DESC
  `);
  return stmt.all(username);
}

function findByStatus(status, options = {}) {
  const db = getDatabase();
  const limit = options.limit || 100;
  const offset = options.offset || 0;
  const stmt = db.prepare(`
    SELECT * FROM sessions 
    WHERE status = ? 
    ORDER BY saved_at DESC 
    LIMIT ? OFFSET ?
  `);
  return stmt.all(status, limit, offset);
}

function findAll(options = {}) {
  const db = getDatabase();
  const limit = options.limit || 100;
  const offset = options.offset || 0;
  const stmt = db.prepare(`
    SELECT * FROM sessions 
    ORDER BY saved_at DESC 
    LIMIT ? OFFSET ?
  `);
  return stmt.all(limit, offset);
}

function findExpired() {
  const db = getDatabase();
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    SELECT * FROM sessions 
    WHERE expires_at IS NOT NULL AND expires_at < ? AND status = 'active'
  `);
  return stmt.all(now);
}

function count(options = {}) {
  const db = getDatabase();
  if (options.username) {
    const stmt = db.prepare('SELECT COUNT(*) as count FROM sessions WHERE username = ?');
    return stmt.get(options.username).count;
  }
  if (options.status) {
    const stmt = db.prepare('SELECT COUNT(*) as count FROM sessions WHERE status = ?');
    return stmt.get(options.status).count;
  }
  const stmt = db.prepare('SELECT COUNT(*) as count FROM sessions');
  return stmt.get().count;
}

function updateById(id, data) {
  const db = getDatabase();
  const fields = [];
  const values = { id };
  
  const allowedFields = ['username', 'cookies', 'local_storage', 'saved_at', 'expires_at', 'status'];
  for (const field of allowedFields) {
    if (data[field] !== undefined) {
      fields.push(`${field} = @${field}`);
      values[field] = data[field];
    }
  }
  
  if (fields.length === 0) {
    return { changes: 0 };
  }
  
  fields.push('updated_at = CURRENT_TIMESTAMP');
  
  const stmt = db.prepare(`UPDATE sessions SET ${fields.join(', ')} WHERE id = @id`);
  const result = stmt.run(values);
  return { changes: result.changes };
}

function updateStatus(id, status) {
  return updateById(id, { status });
}

function markExpired(id) {
  return updateStatus(id, 'expired');
}

function deleteById(id) {
  const db = getDatabase();
  const stmt = db.prepare('DELETE FROM sessions WHERE id = ?');
  const result = stmt.run(id);
  return { changes: result.changes };
}

function deleteByUsername(username) {
  const db = getDatabase();
  const stmt = db.prepare('DELETE FROM sessions WHERE username = ?');
  const result = stmt.run(username);
  return { changes: result.changes };
}

function deleteExpired() {
  const db = getDatabase();
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    DELETE FROM sessions 
    WHERE expires_at IS NOT NULL AND expires_at < ?
  `);
  const result = stmt.run(now);
  return { changes: result.changes };
}

function deleteByStatus(status) {
  const db = getDatabase();
  const stmt = db.prepare('DELETE FROM sessions WHERE status = ?');
  const result = stmt.run(status);
  return { changes: result.changes };
}

function getLatestSession(username) {
  const db = getDatabase();
  const stmt = db.prepare(`
    SELECT * FROM sessions 
    WHERE username = ? AND status = 'active' 
    ORDER BY saved_at DESC 
    LIMIT 1
  `);
  return stmt.get(username);
}

function batchCreate(sessions) {
  const db = getDatabase();
  const stmt = db.prepare(`
    INSERT INTO sessions (username, cookies, local_storage, saved_at, expires_at, status)
    VALUES (@username, @cookies, @local_storage, @saved_at, @expires_at, @status)
  `);
  const insertMany = db.transaction((items) => {
    const results = [];
    for (const item of items) {
      const result = stmt.run({
        username: item.username,
        cookies: item.cookies || null,
        local_storage: item.local_storage || null,
        saved_at: item.saved_at || new Date().toISOString(),
        expires_at: item.expires_at || null,
        status: item.status || 'active'
      });
      results.push({ id: result.lastInsertRowid, ...item });
    }
    return results;
  });
  return insertMany(sessions);
}

module.exports = {
  create,
  findById,
  findByUsername,
  findActiveByUsername,
  findByStatus,
  findAll,
  findExpired,
  count,
  updateById,
  updateStatus,
  markExpired,
  deleteById,
  deleteByUsername,
  deleteExpired,
  deleteByStatus,
  getLatestSession,
  batchCreate
};
