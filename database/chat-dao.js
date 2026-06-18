const { getDatabase } = require('./init');

const TopicDAO = {
  create(data) {
    const db = getDatabase();
    const stmt = db.prepare(`
      INSERT INTO chat_topics (agent_id, topic_id, title, created_at)
      VALUES (@agent_id, @topic_id, @title, @created_at)
    `);
    const result = stmt.run({
      agent_id: data.agent_id,
      topic_id: data.topic_id,
      title: data.title || null,
      created_at: data.created_at || new Date().toISOString()
    });
    return { id: result.lastInsertRowid, ...data };
  },

  findById(id) {
    const db = getDatabase();
    const stmt = db.prepare('SELECT * FROM chat_topics WHERE id = ?');
    return stmt.get(id);
  },

  findByTopicId(topicId) {
    const db = getDatabase();
    const stmt = db.prepare('SELECT * FROM chat_topics WHERE topic_id = ?');
    return stmt.get(topicId);
  },

  findByAgentId(agentId, options = {}) {
    const db = getDatabase();
    const limit = options.limit || 100;
    const offset = options.offset || 0;
    const stmt = db.prepare(`
      SELECT * FROM chat_topics 
      WHERE agent_id = ? 
      ORDER BY created_at DESC 
      LIMIT ? OFFSET ?
    `);
    return stmt.all(agentId, limit, offset);
  },

  findAll(options = {}) {
    const db = getDatabase();
    const limit = options.limit || 100;
    const offset = options.offset || 0;
    const stmt = db.prepare(`
      SELECT * FROM chat_topics 
      ORDER BY created_at DESC 
      LIMIT ? OFFSET ?
    `);
    return stmt.all(limit, offset);
  },

  count(agentId = null) {
    const db = getDatabase();
    if (agentId) {
      const stmt = db.prepare('SELECT COUNT(*) as count FROM chat_topics WHERE agent_id = ?');
      return stmt.get(agentId).count;
    }
    const stmt = db.prepare('SELECT COUNT(*) as count FROM chat_topics');
    return stmt.get().count;
  },

  exists(agentId, topicId) {
    const db = getDatabase();
    const stmt = db.prepare('SELECT 1 FROM chat_topics WHERE agent_id = ? AND topic_id = ?');
    return !!stmt.get(agentId, topicId);
  },

  updateById(id, data) {
    const db = getDatabase();
    const fields = [];
    const values = { id };
    
    const allowedFields = ['title'];
    for (const field of allowedFields) {
      if (data[field] !== undefined) {
        fields.push(`${field} = @${field}`);
        values[field] = data[field];
      }
    }
    
    if (fields.length === 0) {
      return { changes: 0 };
    }
    
    const stmt = db.prepare(`UPDATE chat_topics SET ${fields.join(', ')} WHERE id = @id`);
    const result = stmt.run(values);
    return { changes: result.changes };
  },

  upsert(data) {
    const db = getDatabase();
    const existing = this.findByAgentAndTopicId(data.agent_id, data.topic_id);
    
    if (existing) {
      this.updateById(existing.id, data);
      return { id: existing.id, ...data, updated: true };
    } else {
      return this.create(data);
    }
  },

  findByAgentAndTopicId(agentId, topicId) {
    const db = getDatabase();
    const stmt = db.prepare('SELECT * FROM chat_topics WHERE agent_id = ? AND topic_id = ?');
    return stmt.get(agentId, topicId);
  },

  deleteById(id) {
    const db = getDatabase();
    const stmt = db.prepare('DELETE FROM chat_topics WHERE id = ?');
    const result = stmt.run(id);
    return { changes: result.changes };
  },

  deleteByAgentId(agentId) {
    const db = getDatabase();
    const stmt = db.prepare('DELETE FROM chat_topics WHERE agent_id = ?');
    const result = stmt.run(agentId);
    return { changes: result.changes };
  },

  getTopicWithMessageCount(topicId) {
    const db = getDatabase();
    const stmt = db.prepare(`
      SELECT t.*, COUNT(cr.id) as message_count
      FROM chat_topics t
      LEFT JOIN chat_records cr ON t.topic_id = cr.topic_id
      WHERE t.topic_id = ?
      GROUP BY t.id
    `);
    return stmt.get(topicId);
  }
};

const RecordDAO = {
  create(data) {
    const db = getDatabase();
    const stmt = db.prepare(`
      INSERT INTO chat_records (agent_id, topic_id, role, content, timestamp)
      VALUES (@agent_id, @topic_id, @role, @content, @timestamp)
    `);
    const result = stmt.run({
      agent_id: data.agent_id,
      topic_id: data.topic_id || null,
      role: data.role,
      content: data.content,
      timestamp: data.timestamp || new Date().toISOString()
    });
    return { id: result.lastInsertRowid, ...data };
  },

  findById(id) {
    const db = getDatabase();
    const stmt = db.prepare('SELECT * FROM chat_records WHERE id = ?');
    return stmt.get(id);
  },

  findRecentByAgentId(agentId, days = 3) {
    const db = getDatabase();
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - days);
    const cutoffStr = cutoff.toISOString();
    const stmt = db.prepare(`
      SELECT * FROM chat_records 
      WHERE agent_id = ? AND timestamp >= ?
      ORDER BY timestamp DESC
      LIMIT 1
    `);
    return stmt.all(agentId, cutoffStr);
  },

  findByTopicIdContent(topicId, role, content, timestamp) {
    const db = getDatabase();
    const stmt = db.prepare(`
      SELECT id FROM chat_records 
      WHERE topic_id = ? AND role = ? AND content = ? AND timestamp = ?
      LIMIT 1
    `);
    return stmt.get(topicId, role, content, timestamp);
  },

  findByTopicId(topicId, options = {}) {
    const db = getDatabase();
    const limit = options.limit || 100;
    const offset = options.offset || 0;
    const order = options.order || 'ASC';
    const stmt = db.prepare(`
      SELECT * FROM chat_records 
      WHERE topic_id = ? 
      ORDER BY timestamp ${order}
      LIMIT ? OFFSET ?
    `);
    return stmt.all(topicId, limit, offset);
  },

  findByAgentId(agentId, options = {}) {
    const db = getDatabase();
    const limit = options.limit || 100;
    const offset = options.offset || 0;
    const stmt = db.prepare(`
      SELECT * FROM chat_records 
      WHERE agent_id = ? 
      ORDER BY timestamp DESC 
      LIMIT ? OFFSET ?
    `);
    return stmt.all(agentId, limit, offset);
  },

  findByRole(topicId, role, options = {}) {
    const db = getDatabase();
    const limit = options.limit || 100;
    const offset = options.offset || 0;
    const stmt = db.prepare(`
      SELECT * FROM chat_records 
      WHERE topic_id = ? AND role = ? 
      ORDER BY timestamp ASC 
      LIMIT ? OFFSET ?
    `);
    return stmt.all(topicId, role, limit, offset);
  },

  findAll(options = {}) {
    const db = getDatabase();
    const limit = options.limit || 100;
    const offset = options.offset || 0;
    const stmt = db.prepare(`
      SELECT * FROM chat_records 
      ORDER BY timestamp DESC 
      LIMIT ? OFFSET ?
    `);
    return stmt.all(limit, offset);
  },

  count(options = {}) {
    const db = getDatabase();
    if (options.topic_id) {
      const stmt = db.prepare('SELECT COUNT(*) as count FROM chat_records WHERE topic_id = ?');
      return stmt.get(options.topic_id).count;
    }
    if (options.agent_id) {
      const stmt = db.prepare('SELECT COUNT(*) as count FROM chat_records WHERE agent_id = ?');
      return stmt.get(options.agent_id).count;
    }
    const stmt = db.prepare('SELECT COUNT(*) as count FROM chat_records');
    return stmt.get().count;
  },

  updateById(id, data) {
    const db = getDatabase();
    const fields = [];
    const values = { id };
    
    const allowedFields = ['role', 'content', 'timestamp'];
    for (const field of allowedFields) {
      if (data[field] !== undefined) {
        fields.push(`${field} = @${field}`);
        values[field] = data[field];
      }
    }
    
    if (fields.length === 0) {
      return { changes: 0 };
    }
    
    const stmt = db.prepare(`UPDATE chat_records SET ${fields.join(', ')} WHERE id = @id`);
    const result = stmt.run(values);
    return { changes: result.changes };
  },

  deleteById(id) {
    const db = getDatabase();
    const stmt = db.prepare('DELETE FROM chat_records WHERE id = ?');
    const result = stmt.run(id);
    return { changes: result.changes };
  },

  deleteByTopicId(topicId) {
    const db = getDatabase();
    const stmt = db.prepare('DELETE FROM chat_records WHERE topic_id = ?');
    const result = stmt.run(topicId);
    return { changes: result.changes };
  },

  deleteByAgentId(agentId) {
    const db = getDatabase();
    const stmt = db.prepare('DELETE FROM chat_records WHERE agent_id = ?');
    const result = stmt.run(agentId);
    return { changes: result.changes };
  },

  getLatestByAgent(agentId, limit = 10) {
    const db = getDatabase();
    const stmt = db.prepare(`
      SELECT * FROM chat_records 
      WHERE agent_id = ? 
      ORDER BY timestamp DESC 
      LIMIT ?
    `);
    return stmt.all(agentId, limit);
  },

  getConversationContext(topicId, beforeTimestamp, limit = 20) {
    const db = getDatabase();
    const stmt = db.prepare(`
      SELECT * FROM chat_records 
      WHERE topic_id = ? AND timestamp < ? 
      ORDER BY timestamp DESC 
      LIMIT ?
    `);
    const records = stmt.all(topicId, beforeTimestamp, limit);
    return records.reverse();
  },

  batchCreate(records) {
    const db = getDatabase();
    const stmt = db.prepare(`
      INSERT INTO chat_records (agent_id, topic_id, role, content, timestamp)
      VALUES (@agent_id, @topic_id, @role, @content, @timestamp)
    `);
    const insertMany = db.transaction((items) => {
      const results = [];
      for (const item of items) {
        const result = stmt.run({
          agent_id: item.agent_id,
          topic_id: item.topic_id || null,
          role: item.role,
          content: item.content,
          timestamp: item.timestamp || new Date().toISOString()
        });
        results.push({ id: result.lastInsertRowid, ...item });
      }
      return results;
    });
    return insertMany(records);
  },

  searchContent(keyword, options = {}) {
    const db = getDatabase();
    const limit = options.limit || 100;
    const offset = options.offset || 0;
    const stmt = db.prepare(`
      SELECT * FROM chat_records 
      WHERE content LIKE ? 
      ORDER BY timestamp DESC 
      LIMIT ? OFFSET ?
    `);
    return stmt.all(`%${keyword}%`, limit, offset);
  },

  getDateRange(agentId) {
    const db = getDatabase();
    const stmt = db.prepare(`
      SELECT 
        MIN(timestamp) as first_message,
        MAX(timestamp) as last_message
      FROM chat_records 
      WHERE agent_id = ?
    `);
    return stmt.get(agentId);
  }
};

module.exports = {
  TopicDAO,
  RecordDAO
};
