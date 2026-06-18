const express = require('express');
const { logger } = require('../logger');
const { sessionManager } = require('../session-manager');
const { dataManager } = require('../data-manager');
const { securityMiddleware } = require('../security-middleware');

const router = express.Router();

router.use(securityMiddleware.logRequest);

router.get('/logs', securityMiddleware.requireAuth, (req, res) => {
  try {
    const {
      level = 'info',
      lines = 100,
      startTime,
      endTime
    } = req.query;

    const logs = logger.getRecentLogs({
      level,
      lines: parseInt(lines),
      startTime,
      endTime
    });

    res.json({
      success: true,
      logs,
      count: logs.length,
      requestedAt: new Date().toISOString()
    });
  } catch (error) {
    logger.error('获取日志失败', { error: error.message });
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

router.get('/logs/audit', securityMiddleware.requireAuth, (req, res) => {
  try {
    const { limit = 100 } = req.query;

    const auditLogs = logger.getAuditLogs({
      limit: parseInt(limit)
    });

    res.json({
      success: true,
      logs: auditLogs,
      count: auditLogs.length,
      requestedAt: new Date().toISOString()
    });
  } catch (error) {
    logger.error('获取审计日志失败', { error: error.message });
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

router.post('/logs/clear', securityMiddleware.requireAuth, (req, res) => {
  try {
    const { daysToKeep = 30 } = req.body;

    const result = logger.clearOldLogs(parseInt(daysToKeep));

    if (result.success) {
      res.json({
        success: true,
        message: result.message
      });
    } else {
      res.status(500).json({
        success: false,
        error: result.error
      });
    }
  } catch (error) {
    logger.error('清理日志失败', { error: error.message });
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

router.get('/security/info', securityMiddleware.requireAuth, (req, res) => {
  try {
    const sessionInfo = sessionManager.getSessionInfo();
    const securityInfo = sessionManager.getSecurityInfo();

    res.json({
      success: true,
      session: sessionInfo,
      security: securityInfo,
      retrievedAt: new Date().toISOString()
    });
  } catch (error) {
    logger.error('获取安全信息失败', { error: error.message });
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

router.post('/security/refresh-session', securityMiddleware.requireAuth, (req, res) => {
  try {
    const result = sessionManager.refreshSession();

    if (result.success) {
      logger.info('会话已刷新', { userId: req.userId });
      res.json({
        success: true,
        message: '会话已刷新',
        expiresAt: result.session.expiresAt
      });
    } else {
      res.status(500).json({
        success: false,
        error: result.error
      });
    }
  } catch (error) {
    logger.error('刷新会话失败', { error: error.message });
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

router.post('/security/logout', securityMiddleware.requireAuth, (req, res) => {
  try {
    const result = sessionManager.destroySession();

    if (result.success) {
      logger.info('用户已登出', { userId: req.userId });
      res.json({
        success: true,
        message: '登出成功'
      });
    } else {
      res.status(500).json({
        success: false,
        error: result.error
      });
    }
  } catch (error) {
    logger.error('登出失败', { error: error.message });
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

router.get('/data/stats', securityMiddleware.requireAuth, (req, res) => {
  try {
    const stats = dataManager.getDataStorageStats();

    res.json({
      success: true,
      stats,
      retrievedAt: new Date().toISOString()
    });
  } catch (error) {
    logger.error('获取数据统计失败', { error: error.message });
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

router.post('/data/migrate', securityMiddleware.requireAuth, (req, res) => {
  try {
    logger.info('开始数据迁移', { userId: req.userId });
    
    const result = dataManager.migrateExistingData();

    if (result.success) {
      res.json({
        success: true,
        message: '数据迁移完成',
        migratedCount: result.migratedCount
      });
    } else {
      res.status(500).json({
        success: false,
        error: result.error
      });
    }
  } catch (error) {
    logger.error('数据迁移失败', { error: error.message });
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

router.get('/data/agents/:agentName/files', securityMiddleware.requireAuth, (req, res) => {
  try {
    const { agentName } = req.params;
    const { excludeLatest = 'true' } = req.query;

    const files = dataManager.listAgentDataFiles(agentName, {
      excludeLatest: excludeLatest === 'true'
    });

    res.json({
      success: true,
      files,
      count: files.length,
      agentName,
      retrievedAt: new Date().toISOString()
    });
  } catch (error) {
    logger.error('获取智能体文件列表失败', { error: error.message });
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

router.get('/data/agents/:agentName/files/:fileName', securityMiddleware.requireAuth, (req, res) => {
  try {
    const { agentName, fileName } = req.params;
    const { decrypt = 'false' } = req.query;

    const result = dataManager.getAgentData(agentName, {
      fileName,
      decrypt: decrypt === 'true'
    });

    if (result.success) {
      res.json({
        success: true,
        data: result.data,
        filePath: result.filePath,
        retrievedAt: new Date().toISOString()
      });
    } else {
      res.status(404).json({
        success: false,
        error: result.error
      });
    }
  } catch (error) {
    logger.error('获取智能体数据失败', { error: error.message });
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

module.exports = router;
