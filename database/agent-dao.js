const { getDatabase } = require('./init');

function create(data) {
  const db = getDatabase();
  const stmt = db.prepare(`
    INSERT INTO agents (agent_id, username, name, description, avatar_url)
    VALUES (@agent_id, @username, @name, @description, @avatar_url)
  `);
  const result = stmt.run({
    agent_id: data.agent_id,
    username: data.username || '',
    name: data.name,
    description: data.description || null,
    avatar_url: data.avatar_url || null
  });
  return { id: result.lastInsertRowid, ...data };
}

function findById(id) {
  const db = getDatabase();
  const stmt = db.prepare('SELECT * FROM agents WHERE id = ?');
  return stmt.get(id);
}

function findByAgentId(agentId) {
  const db = getDatabase();
  const stmt = db.prepare('SELECT * FROM agents WHERE agent_id = ?');
  return stmt.get(agentId);
}

function findByName(name) {
  const db = getDatabase();
  const stmt = db.prepare('SELECT * FROM agents WHERE name LIKE ?');
  return stmt.all(`%${name}%`);
}

function findAll(options = {}) {
  const db = getDatabase();
  const limit = options.limit || 100;
  const offset = options.offset || 0;
  const stmt = db.prepare(`
    SELECT * FROM agents 
    ORDER BY created_at DESC 
    LIMIT ? OFFSET ?
  `);
  return stmt.all(limit, offset);
}

function search(keyword, options = {}) {
  const db = getDatabase();
  const limit = options.limit || 100;
  const offset = options.offset || 0;
  const stmt = db.prepare(`
    SELECT * FROM agents 
    WHERE name LIKE ? OR description LIKE ?
    ORDER BY created_at DESC 
    LIMIT ? OFFSET ?
  `);
  const searchTerm = `%${keyword}%`;
  return stmt.all(searchTerm, searchTerm, limit, offset);
}

function count() {
  const db = getDatabase();
  const stmt = db.prepare('SELECT COUNT(*) as count FROM agents');
  return stmt.get().count;
}

function exists(agentId) {
  const db = getDatabase();
  const stmt = db.prepare('SELECT 1 FROM agents WHERE agent_id = ?');
  return !!stmt.get(agentId);
}

function updateById(id, data) {
  const db = getDatabase();
  const fields = [];
  const values = { id };
  
  const allowedFields = ['agent_id', 'username', 'name', 'description', 'avatar_url'];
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
  
  const stmt = db.prepare(`UPDATE agents SET ${fields.join(', ')} WHERE id = @id`);
  const result = stmt.run(values);
  return { changes: result.changes };
}

function updateByAgentId(agentId, data) {
  const db = getDatabase();
  const agent = findByAgentId(agentId);
  if (!agent) {
    return { changes: 0 };
  }
  return updateById(agent.id, data);
}

function upsert(data) {
  const db = getDatabase();
  const existing = findByAgentId(data.agent_id);
  
  if (existing) {
    updateById(existing.id, data);
    return { id: existing.id, ...data, updated: true };
  } else {
    return create(data);
  }
}

function deleteById(id) {
  const db = getDatabase();
  const stmt = db.prepare('DELETE FROM agents WHERE id = ?');
  const result = stmt.run(id);
  return { changes: result.changes };
}

function deleteByAgentId(agentId) {
  const db = getDatabase();
  const stmt = db.prepare('DELETE FROM agents WHERE agent_id = ?');
  const result = stmt.run(agentId);
  return { changes: result.changes };
}

function getAgentWithStats(agentId) {
  const db = getDatabase();
  const stmt = db.prepare(`
    SELECT 
      a.*,
      (SELECT COUNT(*) FROM chat_topics WHERE agent_id = a.agent_id) as topics_count,
      (SELECT COUNT(*) FROM chat_records WHERE agent_id = a.agent_id) as messages_count,
      (SELECT COUNT(*) FROM analysis_results WHERE agent_id = a.agent_id) as analyses_count
    FROM agents a
    WHERE a.agent_id = ?
  `);
  return stmt.get(agentId);
}

function batchCreate(agents) {
  const db = getDatabase();
  const stmt = db.prepare(`
    INSERT INTO agents (agent_id, name, description, avatar_url)
    VALUES (@agent_id, @name, @description, @avatar_url)
  `);
  const insertMany = db.transaction((items) => {
    const results = [];
    for (const item of items) {
      const result = stmt.run({
        agent_id: item.agent_id,
        name: item.name,
        description: item.description || null,
        avatar_url: item.avatar_url || null
      });
      results.push({ id: result.lastInsertRowid, ...item });
    }
    return results;
  });
  return insertMany(agents);
}

function batchUpsert(agents) {
  const db = getDatabase();
  const results = [];
  const insertMany = db.transaction((items) => {
    for (const item of items) {
      const result = upsert(item);
      results.push(result);
    }
    return results;
  });
  return insertMany(agents);
}

function getRecentlyActive(limit = 10) {
  const db = getDatabase();
  const stmt = db.prepare(`
    SELECT a.*, MAX(cr.timestamp) as last_activity
    FROM agents a
    LEFT JOIN chat_records cr ON a.agent_id = cr.agent_id
    GROUP BY a.id
    ORDER BY last_activity DESC
    LIMIT ?
  `);
  return stmt.all(limit);
}

module.exports = {
  create,
  findById,
  findByAgentId,
  findByName,
  findAll,
  search,
  count,
  exists,
  updateById,
  updateByAgentId,
  upsert,
  deleteById,
  deleteByAgentId,
  getAgentWithStats,
  batchCreate,
  batchUpsert,
  getRecentlyActive
};
