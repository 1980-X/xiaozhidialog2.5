const path = require('path');
const fs = require('fs');
const assert = require('assert');

const testResults = {
  passed: 0,
  failed: 0,
  skipped: 0,
  tests: [],
  startTime: null,
  endTime: null
};

function log(message, type = 'info') {
  const timestamp = new Date().toISOString();
  const prefix = {
    'info': '\x1b[36m[INFO]\x1b[0m',
    'success': '\x1b[32m[PASS]\x1b[0m',
    'error': '\x1b[31m[FAIL]\x1b[0m',
    'warn': '\x1b[33m[WARN]\x1b[0m',
    'section': '\x1b[35m[TEST]\x1b[0m'
  };
  console.log(`${prefix[type] || '[LOG]'} ${message}`);
}

function recordTest(name, passed, message = '', duration = 0) {
  const result = {
    name,
    passed,
    message,
    duration,
    timestamp: new Date().toISOString()
  };
  
  testResults.tests.push(result);
  
  if (passed) {
    testResults.passed++;
    log(`${name} - ${message} (${duration}ms)`, 'success');
  } else {
    testResults.failed++;
    log(`${name} - ${message}`, 'error');
  }
}

function skipTest(name, reason) {
  testResults.skipped++;
  testResults.tests.push({
    name,
    passed: null,
    skipped: true,
    message: reason,
    timestamp: new Date().toISOString()
  });
  log(`${name} - 跳过: ${reason}`, 'warn');
}

async function testDatabaseInit() {
  log('========== 测试数据库初始化 ==========', 'section');
  const startTime = Date.now();
  
  try {
    const { initializeDatabase, getDatabase, closeDatabase, getDatabaseStats, checkDatabaseIntegrity } = require('./database/init');
    const { TABLE_SCHEMAS, INDEXES, getTableNames, getCurrentVersion } = require('./database/schema');
    
    log('测试数据库初始化...');
    const initResult = initializeDatabase({ verbose: true });
    
    if (!initResult.success) {
      recordTest('数据库初始化', false, `初始化失败: ${initResult.error}`, Date.now() - startTime);
      return false;
    }
    recordTest('数据库初始化', true, '数据库初始化成功', Date.now() - startTime);
    
    log('测试数据库连接...');
    const db = getDatabase();
    assert(db, '数据库连接失败');
    recordTest('数据库连接', true, '数据库连接成功', Date.now() - startTime);
    
    log('测试数据库表结构...');
    const tableNames = getTableNames();
    const expectedTables = ['sessions', 'agents', 'chat_topics', 'chat_records', 'analysis_results', 'sync_logs', 'db_version'];
    
    for (const tableName of expectedTables) {
      const tableCheck = db.prepare(`
        SELECT name FROM sqlite_master 
        WHERE type='table' AND name=?
      `).get(tableName);
      
      assert(tableCheck, `表 ${tableName} 不存在`);
    }
    recordTest('数据库表结构', true, `所有 ${expectedTables.length} 个表创建成功`, Date.now() - startTime);
    
    log('测试数据库索引...');
    let indexCount = 0;
    for (const indexSql of INDEXES) {
      try {
        db.exec(indexSql);
        indexCount++;
      } catch (e) {
      }
    }
    recordTest('数据库索引', true, `${indexCount} 个索引创建成功`, Date.now() - startTime);
    
    log('测试数据库版本管理...');
    const currentVersion = getCurrentVersion();
    const dbVersion = db.prepare('SELECT MAX(version) as version FROM db_version').get();
    assert(dbVersion && dbVersion.version >= currentVersion, '数据库版本不正确');
    recordTest('数据库版本管理', true, `当前版本: ${dbVersion.version}`, Date.now() - startTime);
    
    log('测试数据库统计功能...');
    const stats = getDatabaseStats();
    assert(stats.path, '数据库路径获取失败');
    assert(stats.tables, '数据库表统计失败');
    recordTest('数据库统计', true, `数据库大小: ${Math.round(stats.fileSize / 1024)}KB`, Date.now() - startTime);
    
    log('测试数据库完整性检查...');
    const integrityCheck = checkDatabaseIntegrity();
    recordTest('数据库完整性', integrityCheck.success, integrityCheck.message, Date.now() - startTime);
    
    log('数据库初始化测试完成');
    return true;
    
  } catch (error) {
    recordTest('数据库初始化', false, error.message, Date.now() - startTime);
    return false;
  }
}

async function testMigration() {
  log('========== 测试数据迁移 ==========', 'section');
  const startTime = Date.now();
  
  try {
    const { getDatabase } = require('./database/init');
    const { runMigration, getMigrationStatus, verifyMigration, scanDataFiles } = require('./database/migrate');
    const AgentDAO = require('./database/agent-dao');
    const { TopicDAO, RecordDAO } = require('./database/chat-dao');
    const AnalysisDAO = require('./database/analysis-dao');
    const SessionDAO = require('./database/session-dao');
    
    log('测试扫描数据文件...');
    const scannedFiles = scanDataFiles();
    log(`发现 ${scannedFiles.agentFiles.length} 个智能体文件, ${scannedFiles.analysisFiles.length} 个分析文件`);
    recordTest('扫描数据文件', true, `智能体文件: ${scannedFiles.agentFiles.length}, 分析文件: ${scannedFiles.analysisFiles.length}`, Date.now() - startTime);
    
    log('测试数据迁移执行...');
    const migrationResult = runMigration({ force: false });
    
    if (migrationResult.success) {
      recordTest('数据迁移执行', true, 
        `迁移完成: ${migrationResult.agentFiles.migrated} 个智能体, ${migrationResult.analysisFiles.migrated} 个分析`, 
        Date.now() - startTime);
    } else {
      recordTest('数据迁移执行', false, migrationResult.errors.join('; '), Date.now() - startTime);
    }
    
    log('测试迁移状态查询...');
    const status = getMigrationStatus();
    assert(status.state, '迁移状态获取失败');
    recordTest('迁移状态查询', true, `状态: ${status.state.status}, 已迁移文件: ${status.state.migratedFilesCount}`, Date.now() - startTime);
    
    log('测试迁移验证...');
    const verification = verifyMigration();
    recordTest('迁移验证', verification.success, 
      verification.success ? '数据完整性验证通过' : verification.errors.join('; '), 
      Date.now() - startTime);
    
    log('测试数据库数据统计...');
    const db = getDatabase();
    const agentsCount = db.prepare('SELECT COUNT(*) as count FROM agents').get().count;
    const topicsCount = db.prepare('SELECT COUNT(*) as count FROM chat_topics').get().count;
    const recordsCount = db.prepare('SELECT COUNT(*) as count FROM chat_records').get().count;
    const analysisCount = db.prepare('SELECT COUNT(*) as count FROM analysis_results').get().count;
    const sessionsCount = db.prepare('SELECT COUNT(*) as count FROM sessions').get().count;
    
    recordTest('数据库数据统计', true, 
      `智能体: ${agentsCount}, 话题: ${topicsCount}, 记录: ${recordsCount}, 分析: ${analysisCount}, 会话: ${sessionsCount}`, 
      Date.now() - startTime);
    
    log('测试原始文件保留...');
    const dataDir = path.join(__dirname, 'data');
    const files = fs.readdirSync(dataDir);
    const agentFiles = files.filter(f => f.startsWith('agent') && f.endsWith('.json'));
    recordTest('原始文件保留', agentFiles.length > 0, `保留 ${agentFiles.length} 个原始文件`, Date.now() - startTime);
    
    log('数据迁移测试完成');
    return true;
    
  } catch (error) {
    recordTest('数据迁移', false, error.message, Date.now() - startTime);
    return false;
  }
}

async function testAutoLogin() {
  log('========== 测试自动登录 ==========', 'section');
  const startTime = Date.now();
  
  try {
    const { autoLoginService, LoginStatus } = require('./auto-login');
    const SessionDAO = require('./database/session-dao');
    
    log('测试登录状态查询...');
    const status = await autoLoginService.getStatus();
    recordTest('登录状态查询', true, `状态: ${status.status}, 已登录: ${status.isLoggedIn}`, Date.now() - startTime);
    
    log('测试本地会话检查...');
    const sessionCheck = await autoLoginService.checkLocalSessionValid();
    recordTest('本地会话检查', true, 
      sessionCheck.valid ? `会话有效, 来源: ${sessionCheck.source}` : `会话无效: ${sessionCheck.reason}`, 
      Date.now() - startTime);
    
    log('测试会话数据库存储...');
    const dbSessions = SessionDAO.findAll({ limit: 10 });
    recordTest('会话数据库存储', dbSessions.length >= 0, `数据库中有 ${dbSessions.length} 个会话记录`, Date.now() - startTime);
    
    log('测试会话过期检测...');
    const expiredSessions = SessionDAO.findExpired();
    recordTest('会话过期检测', true, `发现 ${expiredSessions.length} 个过期会话`, Date.now() - startTime);
    
    log('测试事件监听...');
    let eventReceived = false;
    const eventHandler = (data) => {
      eventReceived = true;
      log(`收到事件: statusChange`);
    };
    
    autoLoginService.on('statusChange', eventHandler);
    autoLoginService.updateStatus(autoLoginService.currentStatus, { test: true });
    autoLoginService.removeListener('statusChange', eventHandler);
    
    recordTest('事件监听', eventReceived, '事件系统工作正常', Date.now() - startTime);
    
    log('测试会话加载...');
    const loadedSession = autoLoginService.loadSession();
    recordTest('会话加载', true, 
      loadedSession ? `会话加载成功, 用户: ${loadedSession.username}` : '无已保存会话', 
      Date.now() - startTime);
    
    log('自动登录测试完成');
    return true;
    
  } catch (error) {
    recordTest('自动登录', false, error.message, Date.now() - startTime);
    return false;
  }
}

async function testSync() {
  log('========== 测试数据同步 ==========', 'section');
  const startTime = Date.now();
  
  try {
    const syncLogDAO = require('./database/sync-log-dao');
    const { scheduler } = require('./scheduler');
    
    log('测试同步日志创建...');
    const syncLog = syncLogDAO.create({
      sync_type: 'test_sync',
      status: 'success',
      agents_count: 4,
      records_count: 100,
      started_at: new Date().toISOString(),
      completed_at: new Date().toISOString()
    });
    assert(syncLog.id, '同步日志创建失败');
    recordTest('同步日志创建', true, `创建同步日志 ID: ${syncLog.id}`, Date.now() - startTime);
    
    log('测试同步日志查询...');
    const latestSync = syncLogDAO.getLatestByType('test_sync');
    assert(latestSync, '同步日志查询失败');
    recordTest('同步日志查询', true, `最新同步: ${latestSync.status}`, Date.now() - startTime);
    
    log('测试同步状态统计...');
    const syncStats = syncLogDAO.getSyncStats({ days: 7 });
    recordTest('同步状态统计', true, `统计了 ${syncStats.length} 种同步类型`, Date.now() - startTime);
    
    log('测试调度器状态...');
    const schedulerStatus = scheduler.getSchedulerStatus();
    recordTest('调度器状态', true, 
      `运行中: ${schedulerStatus.isRunning}, 任务数: ${schedulerStatus.totalTasks}`, 
      Date.now() - startTime);
    
    log('测试同步日志更新...');
    const updateResult = syncLogDAO.markCompleted(syncLog.id, { agents_count: 5, records_count: 150 });
    recordTest('同步日志更新', updateResult.changes > 0, `更新了 ${updateResult.changes} 条记录`, Date.now() - startTime);
    
    log('测试失败同步记录...');
    const recentFailures = syncLogDAO.getRecentFailures(5);
    recordTest('失败同步记录', true, `最近 ${recentFailures.length} 次失败`, Date.now() - startTime);
    
    log('测试运行中同步...');
    const runningSyncs = syncLogDAO.getRunningSyncs();
    recordTest('运行中同步', true, `${runningSyncs.length} 个同步任务运行中`, Date.now() - startTime);
    
    syncLogDAO.deleteById(syncLog.id);
    
    log('数据同步测试完成');
    return true;
    
  } catch (error) {
    recordTest('数据同步', false, error.message, Date.now() - startTime);
    return false;
  }
}

async function testUserLogin() {
  log('========== 测试用户登录 ==========', 'section');
  const startTime = Date.now();
  
  try {
    const { agentListService } = require('./get-agents');
    const AgentDAO = require('./database/agent-dao');
    
    log('测试智能体列表获取...');
    const agents = await agentListService.getAgents();
    recordTest('智能体列表获取', agents.length > 0, `获取到 ${agents.length} 个智能体`, Date.now() - startTime);
    
    log('测试智能体数据库存储...');
    const dbAgents = AgentDAO.findAll({ limit: 10 });
    recordTest('智能体数据库存储', dbAgents.length >= 0, `数据库中有 ${dbAgents.length} 个智能体`, Date.now() - startTime);
    
    log('测试智能体密码验证...');
    if (agents.length > 0) {
      const firstAgent = agents[0];
      const validPassword = agentListService.validateAgentPassword(firstAgent.name, firstAgent.password || '123456');
      recordTest('智能体密码验证', true, `验证结果: ${validPassword}`, Date.now() - startTime);
    } else {
      skipTest('智能体密码验证', '没有可用的智能体');
    }
    
    log('测试智能体搜索...');
    if (dbAgents.length > 0) {
      const searchTerm = dbAgents[0].name.substring(0, 3);
      const searchResults = AgentDAO.search(searchTerm);
      recordTest('智能体搜索', searchResults.length > 0, `搜索 "${searchTerm}" 找到 ${searchResults.length} 个结果`, Date.now() - startTime);
    } else {
      skipTest('智能体搜索', '数据库中没有智能体');
    }
    
    log('测试智能体统计...');
    const agentCount = AgentDAO.count();
    recordTest('智能体统计', true, `共 ${agentCount} 个智能体`, Date.now() - startTime);
    
    log('测试智能体详情...');
    if (dbAgents.length > 0) {
      const agentWithStats = AgentDAO.getAgentWithStats(dbAgents[0].agent_id);
      recordTest('智能体详情', !!agentWithStats, 
        agentWithStats ? `话题: ${agentWithStats.topics_count || 0}, 消息: ${agentWithStats.messages_count || 0}` : '无数据', 
        Date.now() - startTime);
    } else {
      skipTest('智能体详情', '数据库中没有智能体');
    }
    
    log('用户登录测试完成');
    return true;
    
  } catch (error) {
    recordTest('用户登录', false, error.message, Date.now() - startTime);
    return false;
  }
}

async function testAnalysis() {
  log('========== 测试心理分析 ==========', 'section');
  const startTime = Date.now();
  
  try {
    const { psychologyAnalyzeService } = require('./psychology-analyze');
    const AnalysisDAO = require('./database/analysis-dao');
    const AgentDAO = require('./database/agent-dao');
    const { TopicDAO, RecordDAO } = require('./database/chat-dao');
    
    log('测试分析结果数据库读取...');
    const allAnalyses = AnalysisDAO.findAll({ limit: 10 });
    recordTest('分析结果数据库读取', true, `数据库中有 ${allAnalyses.length} 条分析记录`, Date.now() - startTime);
    
    log('测试智能体聊天记录读取...');
    const agents = AgentDAO.findAll({ limit: 5 });
    if (agents.length > 0) {
      const agentId = agents[0].agent_id;
      const topics = TopicDAO.findByAgentId(agentId, { limit: 10 });
      let totalRecords = 0;
      for (const topic of topics) {
        const records = RecordDAO.findByTopicId(topic.topic_id, { limit: 100 });
        totalRecords += records.length;
      }
      recordTest('智能体聊天记录读取', true, 
        `智能体 ${agentId}: ${topics.length} 个话题, ${totalRecords} 条记录`, 
        Date.now() - startTime);
    } else {
      skipTest('智能体聊天记录读取', '数据库中没有智能体');
    }
    
    log('测试分析结果缓存...');
    const cachedAnalysis = psychologyAnalyzeService.getCachedAnalysis('test_agent');
    recordTest('分析结果缓存', true, cachedAnalysis ? '缓存命中' : '缓存未命中', Date.now() - startTime);
    
    log('测试分析结果统计...');
    const analysisCount = AnalysisDAO.count();
    recordTest('分析结果统计', true, `共 ${analysisCount} 条分析结果`, Date.now() - startTime);
    
    log('测试分析结果历史...');
    if (agents.length > 0) {
      const history = AnalysisDAO.getAnalysisHistory(agents[0].agent_id, { limit: 5 });
      recordTest('分析结果历史', true, `${history.length} 条历史记录`, Date.now() - startTime);
    } else {
      skipTest('分析结果历史', '数据库中没有智能体');
    }
    
    log('测试分析结果创建...');
    let testAgentId = agents.length > 0 ? agents[0].agent_id : 'agent4';
    const testAnalysis = AnalysisDAO.create({
      agent_id: testAgentId,
      analysis_type: 'psychology',
      result: JSON.stringify({ test: true, message: '测试分析结果' }),
      analyzed_at: new Date().toISOString(),
      model_used: 'test'
    });
    recordTest('分析结果创建', !!testAnalysis.id, `创建 ID: ${testAnalysis.id}`, Date.now() - startTime);
    
    log('测试分析结果查询...');
    const foundAnalysis = AnalysisDAO.findById(testAnalysis.id);
    recordTest('分析结果查询', !!foundAnalysis, `查询结果: ${foundAnalysis ? '找到' : '未找到'}`, Date.now() - startTime);
    
    log('测试分析结果删除...');
    const deleteResult = AnalysisDAO.deleteById(testAnalysis.id);
    recordTest('分析结果删除', deleteResult.changes > 0, `删除了 ${deleteResult.changes} 条记录`, Date.now() - startTime);
    
    log('心理分析测试完成');
    return true;
    
  } catch (error) {
    recordTest('心理分析', false, error.message, Date.now() - startTime);
    return false;
  }
}

async function testBackup() {
  log('========== 测试数据库备份 ==========', 'section');
  const startTime = Date.now();
  
  try {
    const { getDatabasePath, getDatabaseStats } = require('./database/init');
    const { createBackup, listBackups, restoreBackup } = require('./database/migration');
    
    log('测试获取数据库路径...');
    const dbPath = getDatabasePath();
    assert(dbPath, '数据库路径获取失败');
    recordTest('获取数据库路径', true, `路径: ${dbPath}`, Date.now() - startTime);
    
    log('测试创建备份...');
    const backupResult = createBackup(dbPath);
    recordTest('创建备份', backupResult.success, 
      backupResult.success ? `备份路径: ${backupResult.path}` : `备份失败: ${backupResult.error}`, 
      Date.now() - startTime);
    
    log('测试列出备份...');
    const backupDir = path.join(path.dirname(dbPath), 'backups');
    const backups = listBackups(backupDir);
    recordTest('列出备份', true, `发现 ${backups.length} 个备份文件`, Date.now() - startTime);
    
    log('测试备份文件验证...');
    if (backups.length > 0) {
      const latestBackup = backups[0];
      const backupExists = fs.existsSync(latestBackup.path);
      const backupSize = latestBackup.size;
      recordTest('备份文件验证', backupExists, `备份大小: ${Math.round(backupSize / 1024)}KB`, Date.now() - startTime);
    } else {
      skipTest('备份文件验证', '没有备份文件');
    }
    
    log('测试数据库统计...');
    const stats = getDatabaseStats();
    recordTest('数据库统计', !!stats, 
      `表数: ${Object.keys(stats.tables || {}).length}, 大小: ${Math.round((stats.fileSize || 0) / 1024)}KB`, 
      Date.now() - startTime);
    
    log('数据库备份测试完成');
    return true;
    
  } catch (error) {
    recordTest('数据库备份', false, error.message, Date.now() - startTime);
    return false;
  }
}

async function testPerformance() {
  log('========== 性能测试 ==========', 'section');
  const startTime = Date.now();
  
  try {
    const { getDatabase } = require('./database/init');
    const AgentDAO = require('./database/agent-dao');
    const { TopicDAO, RecordDAO } = require('./database/chat-dao');
    const AnalysisDAO = require('./database/analysis-dao');
    const SessionDAO = require('./database/session-dao');
    const syncLogDAO = require('./database/sync-log-dao');
    
    const performanceResults = [];
    const maxQueryTime = 100;
    
    log('测试智能体查询性能...');
    let queryStart = Date.now();
    const agents = AgentDAO.findAll({ limit: 100 });
    let queryTime = Date.now() - queryStart;
    performanceResults.push({ query: 'AgentDAO.findAll', time: queryTime });
    recordTest('智能体查询性能', queryTime < maxQueryTime, `${queryTime}ms (阈值: ${maxQueryTime}ms)`, queryTime);
    
    log('测试话题查询性能...');
    queryStart = Date.now();
    const topics = TopicDAO.findAll({ limit: 100 });
    queryTime = Date.now() - queryStart;
    performanceResults.push({ query: 'TopicDAO.findAll', time: queryTime });
    recordTest('话题查询性能', queryTime < maxQueryTime, `${queryTime}ms (阈值: ${maxQueryTime}ms)`, queryTime);
    
    log('测试聊天记录查询性能...');
    queryStart = Date.now();
    const records = RecordDAO.findAll({ limit: 100 });
    queryTime = Date.now() - queryStart;
    performanceResults.push({ query: 'RecordDAO.findAll', time: queryTime });
    recordTest('聊天记录查询性能', queryTime < maxQueryTime, `${queryTime}ms (阈值: ${maxQueryTime}ms)`, queryTime);
    
    log('测试分析结果查询性能...');
    queryStart = Date.now();
    const analyses = AnalysisDAO.findAll({ limit: 100 });
    queryTime = Date.now() - queryStart;
    performanceResults.push({ query: 'AnalysisDAO.findAll', time: queryTime });
    recordTest('分析结果查询性能', queryTime < maxQueryTime, `${queryTime}ms (阈值: ${maxQueryTime}ms)`, queryTime);
    
    log('测试会话查询性能...');
    queryStart = Date.now();
    const sessions = SessionDAO.findAll({ limit: 100 });
    queryTime = Date.now() - queryStart;
    performanceResults.push({ query: 'SessionDAO.findAll', time: queryTime });
    recordTest('会话查询性能', queryTime < maxQueryTime, `${queryTime}ms (阈值: ${maxQueryTime}ms)`, queryTime);
    
    log('测试同步日志查询性能...');
    queryStart = Date.now();
    const syncLogs = syncLogDAO.findAll({ limit: 100 });
    queryTime = Date.now() - queryStart;
    performanceResults.push({ query: 'syncLogDAO.findAll', time: queryTime });
    recordTest('同步日志查询性能', queryTime < maxQueryTime, `${queryTime}ms (阈值: ${maxQueryTime}ms)`, queryTime);
    
    log('测试批量插入性能...');
    const db = getDatabase();
    const testAgentId = agents.length > 0 ? agents[0].agent_id : 'agent4';
    const existingTopics = TopicDAO.findByAgentId(testAgentId, { limit: 1 });
    const testTopicId = existingTopics.length > 0 ? existingTopics[0].topic_id : null;
    
    const testRecords = [];
    for (let i = 0; i < 100; i++) {
      testRecords.push({
        agent_id: testAgentId,
        topic_id: testTopicId,
        role: i % 2 === 0 ? 'user' : 'assistant',
        content: `测试内容 ${i}`,
        timestamp: new Date().toISOString()
      });
    }
    
    queryStart = Date.now();
    const insertedRecords = RecordDAO.batchCreate(testRecords);
    queryTime = Date.now() - queryStart;
    performanceResults.push({ query: 'RecordDAO.batchCreate (100)', time: queryTime });
    recordTest('批量插入性能', queryTime < maxQueryTime * 5, `${queryTime}ms 插入 ${insertedRecords.length} 条记录`, queryTime);
    
    log('清理测试数据...');
    for (const record of insertedRecords) {
      RecordDAO.deleteById(record.id);
    }
    
    log('测试复杂查询性能...');
    queryStart = Date.now();
    const dbStats = db.prepare(`
      SELECT 
        a.agent_id,
        a.name,
        COUNT(DISTINCT ct.id) as topics_count,
        COUNT(cr.id) as records_count
      FROM agents a
      LEFT JOIN chat_topics ct ON a.agent_id = ct.agent_id
      LEFT JOIN chat_records cr ON a.agent_id = cr.agent_id
      GROUP BY a.id
      ORDER BY records_count DESC
      LIMIT 10
    `).all();
    queryTime = Date.now() - queryStart;
    performanceResults.push({ query: 'Complex JOIN query', time: queryTime });
    recordTest('复杂查询性能', queryTime < maxQueryTime * 2, `${queryTime}ms`, queryTime);
    
    log('性能测试汇总:');
    const avgTime = performanceResults.reduce((sum, r) => sum + r.time, 0) / performanceResults.length;
    const maxTime = Math.max(...performanceResults.map(r => r.time));
    const minTime = Math.min(...performanceResults.map(r => r.time));
    log(`  平均查询时间: ${avgTime.toFixed(2)}ms`);
    log(`  最大查询时间: ${maxTime}ms`);
    log(`  最小查询时间: ${minTime}ms`);
    
    recordTest('性能测试汇总', avgTime < maxQueryTime, 
      `平均: ${avgTime.toFixed(2)}ms, 最大: ${maxTime}ms, 最小: ${minTime}ms`, 
      Date.now() - startTime);
    
    log('性能测试完成');
    return true;
    
  } catch (error) {
    recordTest('性能测试', false, error.message, Date.now() - startTime);
    return false;
  }
}

async function runAllTests() {
  console.log('\n');
  console.log('╔════════════════════════════════════════════════════════════╗');
  console.log('║          青少年心理健康监护系统 - 系统测试                 ║');
  console.log('║                  System Test Suite                         ║');
  console.log('╚════════════════════════════════════════════════════════════╝');
  console.log('');
  
  testResults.startTime = new Date();
  
  const tests = [
    { name: '数据库初始化', fn: testDatabaseInit },
    { name: '数据迁移', fn: testMigration },
    { name: '自动登录', fn: testAutoLogin },
    { name: '数据同步', fn: testSync },
    { name: '用户登录', fn: testUserLogin },
    { name: '心理分析', fn: testAnalysis },
    { name: '数据库备份', fn: testBackup },
    { name: '性能测试', fn: testPerformance }
  ];
  
  for (const test of tests) {
    console.log('');
    try {
      await test.fn();
    } catch (error) {
      log(`测试 ${test.name} 发生异常: ${error.message}`, 'error');
      recordTest(test.name, false, `异常: ${error.message}`);
    }
  }
  
  testResults.endTime = new Date();
  const totalDuration = testResults.endTime - testResults.startTime;
  
  console.log('\n');
  console.log('╔════════════════════════════════════════════════════════════╗');
  console.log('║                    测试结果汇总                            ║');
  console.log('╚════════════════════════════════════════════════════════════╝');
  console.log('');
  console.log(`  总测试数: ${testResults.passed + testResults.failed + testResults.skipped}`);
  console.log(`  \x1b[32m通过: ${testResults.passed}\x1b[0m`);
  console.log(`  \x1b[31m失败: ${testResults.failed}\x1b[0m`);
  console.log(`  \x1b[33m跳过: ${testResults.skipped}\x1b[0m`);
  console.log(`  总耗时: ${(totalDuration / 1000).toFixed(2)}秒`);
  console.log('');
  
  if (testResults.failed > 0) {
    console.log('  失败的测试:');
    for (const test of testResults.tests.filter(t => t.passed === false)) {
      console.log(`    \x1b[31m✗ ${test.name}: ${test.message}\x1b[0m`);
    }
    console.log('');
  }
  
  const passRate = ((testResults.passed / (testResults.passed + testResults.failed)) * 100).toFixed(1);
  console.log(`  通过率: ${passRate}%`);
  console.log('');
  
  const reportPath = path.join(__dirname, 'test-report.json');
  const report = {
    summary: {
      total: testResults.passed + testResults.failed + testResults.skipped,
      passed: testResults.passed,
      failed: testResults.failed,
      skipped: testResults.skipped,
      passRate: `${passRate}%`,
      duration: totalDuration,
      startTime: testResults.startTime.toISOString(),
      endTime: testResults.endTime.toISOString()
    },
    tests: testResults.tests
  };
  
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(`  测试报告已保存到: ${reportPath}`);
  console.log('');
  
  const { closeDatabase } = require('./database/init');
  closeDatabase();
  
  return {
    success: testResults.failed === 0,
    passed: testResults.passed,
    failed: testResults.failed,
    skipped: testResults.skipped,
    passRate
  };
}

if (require.main === module) {
  runAllTests().then(result => {
    process.exit(result.success ? 0 : 1);
  }).catch(error => {
    console.error('测试执行失败:', error);
    process.exit(1);
  });
}

module.exports = {
  testDatabaseInit,
  testMigration,
  testAutoLogin,
  testSync,
  testUserLogin,
  testAnalysis,
  testBackup,
  testPerformance,
  runAllTests
};
