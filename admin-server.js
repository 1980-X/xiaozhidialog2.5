const express = require('express');
const fs = require('fs');
const path = require('path');
const { logger } = require('./logger');
const { securityMiddleware } = require('./security-middleware');
const { initializeDatabase, getDatabaseStats, getDatabasePath, checkDatabaseIntegrity } = require('./database/init');
const { syncService } = require('./sync-service');
const { multiAccountManager, AccountStatus } = require('./multi-account-login');
const { agentListService } = require('./get-agents');
const { psychologyAnalyzeService } = require('./psychology-analyze');
const { sessionManager } = require('./session-manager');
const { dataManager } = require('./data-manager');
const analysisDAO = require('./database/analysis-dao');
const agentDAO = require('./database/agent-dao');
const syncLogDAO = require('./database/sync-log-dao');
const { verifyAdminCredentials, createAdminToken, verifyAdminToken } = require('./lib/admin-auth');
const { registerAdminRoutes } = require('./lib/admin-routes');

const adminApp = express();
const adminPort = process.env.ADMIN_PORT || 8301;

adminApp.use(express.static('public'));
adminApp.use(express.json({ limit: '10mb' }));
adminApp.use(securityMiddleware.cors());
adminApp.use(securityMiddleware.logRequest);

function checkSession() {
  const sessionDir = path.join(__dirname, 'session');
  if (!fs.existsSync(sessionDir)) {
    return { logged: false, username: null };
  }

  const sessionDirs = fs.readdirSync(sessionDir, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => d.name);

  for (const dirName of sessionDirs) {
    const sessionPath = path.join(sessionDir, dirName, 'session.json');
    if (fs.existsSync(sessionPath)) {
      try {
        const sessionData = JSON.parse(fs.readFileSync(sessionPath, 'utf8'));
        if (sessionData.username) {
          return { logged: true, username: sessionData.username };
        }
        if (sessionData.localStorage && sessionData.localStorage.user) {
          try {
            const user = JSON.parse(sessionData.localStorage.user);
            if (user.username) {
              return { logged: true, username: user.username };
            }
          } catch (e) {}
        }
      } catch (e) {}
    }
  }

  const loggedInAccounts = multiAccountManager.getLoggedInAccounts();
  if (loggedInAccounts.length > 0) {
    return { logged: true, username: loggedInAccounts[0] };
  }

  return { logged: false, username: null };
}

registerAdminRoutes(adminApp, { verifyAdminToken, checkSession, requireAuth: true });

adminApp.post('/api/admin/login', (req, res) => {
  try {
    const { username, password } = req.body;

    if (!verifyAdminCredentials(username, password)) {
      logger.warn('后台管理登录失败', { username });
      return res.json({
        success: false,
        error: '用户名或密码错误'
      });
    }

    const token = createAdminToken();

    logger.info('后台管理登录成功', { username });

    res.json({
      success: true,
      message: '登录成功',
      token
    });
  } catch (error) {
    logger.error('后台管理登录失败', { error: error.message });
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

adminApp.get('/api/agents', verifyAdminToken, (req, res) => {
  try {
    const agents = agentDAO.findAll();
    res.json(agents);
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

adminApp.get('/api/security/logs', verifyAdminToken, (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 100;
    const logs = logger.getRecentLogs(limit);
    res.json({
      success: true,
      logs
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

adminApp.get('/api/security/logs/audit', verifyAdminToken, (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 100;
    const logs = logger.getRecentLogs({ limit, level: 'audit' });
    res.json({
      success: true,
      logs
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

adminApp.get('/api/data/stats', verifyAdminToken, (req, res) => {
  try {
    const dbStats = getDatabaseStats();
    const agentCount = agentDAO.count();
    const analysisCount = analysisDAO.count();

    res.json({
      success: true,
      stats: {
        ...dbStats,
        agentCount,
        analysisCount
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

adminApp.get('/api/database/integrity', verifyAdminToken, (req, res) => {
  try {
    const result = checkDatabaseIntegrity();
    res.json({
      success: true,
      ...result
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

function startAdminServer() {
  const adminServer = adminApp.listen(adminPort, () => {
    console.log(`\n✓ 后台管理服务运行在 http://localhost:${adminPort}`);
    console.log(`✓ 后台管理页面：http://localhost:${adminPort}/admin.html\n`);
    logger.info('后台管理服务启动成功', { port: adminPort });
  });
  
  adminServer.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      logger.error(`后台管理端口 ${adminPort} 启动时仍被占用`, { port: adminPort });
      console.error(`\n✗ 后台管理端口 ${adminPort} 被占用，请重试\n`);
    } else {
      logger.error('后台管理服务启动失败', { error: error.message });
      console.error(`\n✗ 后台管理服务启动失败：${error.message}\n`);
    }
    process.exit(1);
  });
}

module.exports = { startAdminServer, adminApp };

if (require.main === module) {
  startAdminServer();
}
