const { getDatabase } = require('./init');

function create(data) {
  const db = getDatabase();
  const stmt = db.prepare(`
    INSERT INTO analysis_results (agent_id, analysis_type, result, analyzed_at, model_used)
    VALUES (@agent_id, @analysis_type, @result, @analyzed_at, @model_used)
  `);
  const result = stmt.run({
    agent_id: data.agent_id,
    analysis_type: data.analysis_type || 'psychology',
    result: data.result,
    analyzed_at: data.analyzed_at || new Date().toISOString(),
    model_used: data.model_used || null
  });
  return { id: result.lastInsertRowid, ...data };
}

function findById(id) {
  const db = getDatabase();
  const stmt = db.prepare('SELECT * FROM analysis_results WHERE id = ?');
  return stmt.get(id);
}

function findByAgentId(agentId, options = {}) {
  const db = getDatabase();
  const limit = options.limit || 100;
  const offset = options.offset || 0;
  const stmt = db.prepare(`
    SELECT * FROM analysis_results 
    WHERE agent_id = ? 
    ORDER BY analyzed_at DESC 
    LIMIT ? OFFSET ?
  `);
  return stmt.all(agentId, limit, offset);
}

function findByType(analysisType, options = {}) {
  const db = getDatabase();
  const limit = options.limit || 100;
  const offset = options.offset || 0;
  const stmt = db.prepare(`
    SELECT * FROM analysis_results 
    WHERE analysis_type = ? 
    ORDER BY analyzed_at DESC 
    LIMIT ? OFFSET ?
  `);
  return stmt.all(analysisType, limit, offset);
}

function findByAgentAndType(agentId, analysisType, options = {}) {
  const db = getDatabase();
  const limit = options.limit || 100;
  const offset = options.offset || 0;
  const stmt = db.prepare(`
    SELECT * FROM analysis_results 
    WHERE agent_id = ? AND analysis_type = ? 
    ORDER BY analyzed_at DESC 
    LIMIT ? OFFSET ?
  `);
  return stmt.all(agentId, analysisType, limit, offset);
}

function findAll(options = {}) {
  const db = getDatabase();
  const limit = options.limit || 100;
  const offset = options.offset || 0;
  const stmt = db.prepare(`
    SELECT * FROM analysis_results 
    ORDER BY analyzed_at DESC 
    LIMIT ? OFFSET ?
  `);
  return stmt.all(limit, offset);
}

function count(options = {}) {
  const db = getDatabase();
  if (options.agent_id) {
    const stmt = db.prepare('SELECT COUNT(*) as count FROM analysis_results WHERE agent_id = ?');
    return stmt.get(options.agent_id).count;
  }
  if (options.analysis_type) {
    const stmt = db.prepare('SELECT COUNT(*) as count FROM analysis_results WHERE analysis_type = ?');
    return stmt.get(options.analysis_type).count;
  }
  const stmt = db.prepare('SELECT COUNT(*) as count FROM analysis_results');
  return stmt.get().count;
}

function getLatestByAgent(agentId, analysisType = null) {
  const db = getDatabase();
  if (analysisType) {
    const stmt = db.prepare(`
      SELECT * FROM analysis_results 
      WHERE agent_id = ? AND analysis_type = ? 
      ORDER BY analyzed_at DESC 
      LIMIT 1
    `);
    return stmt.get(agentId, analysisType);
  }
  const stmt = db.prepare(`
    SELECT * FROM analysis_results 
    WHERE agent_id = ? 
    ORDER BY analyzed_at DESC 
    LIMIT 1
  `);
  return stmt.get(agentId);
}

function updateById(id, data) {
  const db = getDatabase();
  const fields = [];
  const values = { id };
  
  const allowedFields = ['analysis_type', 'result', 'analyzed_at', 'model_used'];
  for (const field of allowedFields) {
    if (data[field] !== undefined) {
      fields.push(`${field} = @${field}`);
      values[field] = data[field];
    }
  }
  
  if (fields.length === 0) {
    return { changes: 0 };
  }
  
  const stmt = db.prepare(`UPDATE analysis_results SET ${fields.join(', ')} WHERE id = @id`);
  const result = stmt.run(values);
  return { changes: result.changes };
}

function deleteById(id) {
  const db = getDatabase();
  const stmt = db.prepare('DELETE FROM analysis_results WHERE id = ?');
  const result = stmt.run(id);
  return { changes: result.changes };
}

function deleteByAgentId(agentId) {
  const db = getDatabase();
  const stmt = db.prepare('DELETE FROM analysis_results WHERE agent_id = ?');
  const result = stmt.run(agentId);
  return { changes: result.changes };
}

function deleteByType(analysisType) {
  const db = getDatabase();
  const stmt = db.prepare('DELETE FROM analysis_results WHERE analysis_type = ?');
  const result = stmt.run(analysisType);
  return { changes: result.changes };
}

function deleteOlderThan(date) {
  const db = getDatabase();
  const stmt = db.prepare('DELETE FROM analysis_results WHERE analyzed_at < ?');
  const result = stmt.run(date);
  return { changes: result.changes };
}

function batchCreate(analyses) {
  const db = getDatabase();
  const stmt = db.prepare(`
    INSERT INTO analysis_results (agent_id, analysis_type, result, analyzed_at, model_used)
    VALUES (@agent_id, @analysis_type, @result, @analyzed_at, @model_used)
  `);
  const insertMany = db.transaction((items) => {
    const results = [];
    for (const item of items) {
      const result = stmt.run({
        agent_id: item.agent_id,
        analysis_type: item.analysis_type || 'psychology',
        result: item.result,
        analyzed_at: item.analyzed_at || new Date().toISOString(),
        model_used: item.model_used || null
      });
      results.push({ id: result.lastInsertRowid, ...item });
    }
    return results;
  });
  return insertMany(analyses);
}

function getAnalysisStats(agentId) {
  const db = getDatabase();
  const stmt = db.prepare(`
    SELECT 
      analysis_type,
      COUNT(*) as count,
      MAX(analyzed_at) as last_analyzed
    FROM analysis_results 
    WHERE agent_id = ? 
    GROUP BY analysis_type
  `);
  return stmt.all(agentId);
}

function getAnalysisHistory(agentId, options = {}) {
  const db = getDatabase();
  const limit = options.limit || 10;
  const analysisType = options.analysis_type;
  
  if (analysisType) {
    const stmt = db.prepare(`
      SELECT * FROM analysis_results 
      WHERE agent_id = ? AND analysis_type = ? 
      ORDER BY analyzed_at DESC 
      LIMIT ?
    `);
    return stmt.all(agentId, analysisType, limit);
  }
  
  const stmt = db.prepare(`
    SELECT * FROM analysis_results 
    WHERE agent_id = ? 
    ORDER BY analyzed_at DESC 
    LIMIT ?
  `);
  return stmt.all(agentId, limit);
}

function searchResult(keyword, options = {}) {
  const db = getDatabase();
  const limit = options.limit || 100;
  const offset = options.offset || 0;
  const stmt = db.prepare(`
    SELECT * FROM analysis_results 
    WHERE result LIKE ? 
    ORDER BY analyzed_at DESC 
    LIMIT ? OFFSET ?
  `);
  return stmt.all(`%${keyword}%`, limit, offset);
}

function getDateRange(agentId) {
  const db = getDatabase();
  const stmt = db.prepare(`
    SELECT 
      MIN(analyzed_at) as first_analysis,
      MAX(analyzed_at) as last_analysis
    FROM analysis_results 
    WHERE agent_id = ?
  `);
  return stmt.get(agentId);
}

module.exports = {
  create,
  findById,
  findByAgentId,
  findByType,
  findByAgentAndType,
  findAll,
  count,
  getLatestByAgent,
  updateById,
  deleteById,
  deleteByAgentId,
  deleteByType,
  deleteOlderThan,
  batchCreate,
  getAnalysisStats,
  getAnalysisHistory,
  searchResult,
  getDateRange
};
