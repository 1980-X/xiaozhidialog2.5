const fs = require('fs');
const path = require('path');
const { logger, OperationType } = require('../logger');
const { sessionManager } = require('../session-manager');
const { dataManager } = require('../data-manager');
const { initializeDatabase, getDatabaseStats, getDatabasePath, checkDatabaseIntegrity } = require('../database/init');
const { syncService } = require('../sync-service');
const { multiAccountManager, AccountStatus } = require('../multi-account-login');
const analysisDAO = require('../database/analysis-dao');
const agentDAO = require('../database/agent-dao');
const syncLogDAO = require('../database/sync-log-dao');
const { autoLoginService } = require('../auto-login');

const PROJECT_ROOT = path.resolve(__dirname, '..');

function checkData() {
  const dataPath = path.join(PROJECT_ROOT, 'data');
  if (!fs.existsSync(dataPath)) {
    return false;
  }
  const files = fs.readdirSync(dataPath);
  return files.some(file => file.endsWith('_latest.json') && file.startsWith('agent'));
}

function checkAnalysis() {
  const analysisPath = path.join(PROJECT_ROOT, 'data', 'analysis', 'analysis-latest.json');
  return fs.existsSync(analysisPath);
}

function registerAdminRoutes(app, options) {
  const { verifyAdminToken, checkSession, requireAuth } = options;
  const auth = requireAuth && verifyAdminToken ? [verifyAdminToken] : [];

  app.get('/api/system/status', ...auth, async (req, res) => {
    try {
      logger.info('系统状态查询');

      const session = checkSession();
      const sessionInfo = sessionManager.getSessionInfo();
      const dataStorageStats = dataManager.getDataStorageStats();
      const dbStats = getDatabaseStats ? getDatabaseStats() : null;

      const uptime = process.uptime();
      const memoryUsage = process.memoryUsage();

      const systemStatus = {
        success: true,
        timestamp: new Date().toISOString(),
        uptime: {
          seconds: Math.floor(uptime),
          formatted: `${Math.floor(uptime / 3600)}h ${Math.floor((uptime % 3600) / 60)}m ${Math.floor(uptime % 60)}s`
        },
        memory: {
          heapUsed: Math.round(memoryUsage.heapUsed / 1024 / 1024),
          heapTotal: Math.round(memoryUsage.heapTotal / 1024 / 1024),
          rss: Math.round(memoryUsage.rss / 1024 / 1024),
          unit: 'MB'
        },
        session: {
          logged: session.logged,
          username: session.username,
          sessionInfo: sessionInfo.valid ? {
            createdAt: sessionInfo.createdAt,
            expiresAt: sessionInfo.expiresAt,
            timeRemaining: Math.floor(sessionInfo.timeRemaining / 1000 / 60)
          } : null
        },
        data: {
          hasData: checkData(),
          hasAnalysis: checkAnalysis(),
          storageStats: dataStorageStats
        },
        database: dbStats ? {
          version: dbStats.version,
          fileSize: dbStats.fileSize,
          tables: dbStats.tables
        } : null,
        config: {
          syncEnabled: process.env.SYNC_ENABLED === 'true',
          syncInterval: parseInt(process.env.SYNC_INTERVAL) || 60,
          autoLogin: process.env.AUTO_LOGIN_ON_START === 'true',
          autoSync: process.env.AUTO_SYNC_ON_START === 'true',
          multiAccount: !!(process.env.XIAOZHI_ACCOUNTS && JSON.parse(process.env.XIAOZHI_ACCOUNTS).length > 1)
        }
      };

      res.json(systemStatus);
    } catch (error) {
      logger.error('系统状态查询失败', { error: error.message });
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  });

  app.get('/api/sync/status', ...auth, async (req, res) => {
    try {
      logger.info('同步状态查询');

      const latestSync = syncLogDAO.getLatestCompleted();
      const latestSuccess = syncLogDAO.getLatestSuccessful('full_sync');
      const runningSyncs = syncLogDAO.getRunningSyncs();
      const isActuallyRunning = runningSyncs.length > 0 && syncService.isSyncing;
      const syncStats = syncLogDAO.getSyncStats({ days: 7 });
      const recentFailures = syncLogDAO.getRecentFailures(5);
      const recentLogs = syncLogDAO.findAll({ limit: 20 });

      const { TopicDAO, RecordDAO } = require('../database/chat-dao');
      const totalTopics = TopicDAO.count();
      const totalRecords = RecordDAO.count();

      const syncStatus = {
        success: true,
        timestamp: new Date().toISOString(),
        isRunning: isActuallyRunning,
        runningSyncs: runningSyncs.map(s => ({
          id: s.id,
          startedAt: s.started_at,
          duration: Math.floor((new Date() - new Date(s.started_at)) / 1000)
        })),
        latestSync: latestSync ? {
          id: latestSync.id,
          status: latestSync.status,
          startedAt: latestSync.started_at,
          completedAt: latestSync.completed_at,
          agentsCount: latestSync.agents_count,
          recordsCount: totalRecords,
          topicsCount: totalTopics,
          errorMessage: latestSync.error_message
        } : null,
        latestSuccess: latestSuccess ? {
          id: latestSuccess.id,
          completedAt: latestSuccess.completed_at,
          agentsCount: latestSuccess.agents_count,
          recordsCount: totalRecords
        } : null,
        stats: syncStats.map(s => ({
          syncType: s.sync_type,
          totalCount: s.total_count,
          successCount: s.success_count,
          failedCount: s.failed_count,
          runningCount: s.running_count,
          avgAgents: s.avg_agents,
          avgRecords: s.avg_records,
          lastSync: s.last_sync
        })),
        recentFailures: recentFailures.map(f => ({
          id: f.id,
          startedAt: f.started_at,
          errorMessage: f.error_message
        })),
        recentLogs: recentLogs.map(l => ({
          id: l.id,
          syncType: l.sync_type,
          status: l.status,
          startedAt: l.started_at,
          completedAt: l.completed_at,
          agentsCount: l.agents_count,
          recordsCount: l.records_count,
          errorMessage: l.error_message
        })),
        config: {
          syncEnabled: process.env.SYNC_ENABLED === 'true',
          syncInterval: parseInt(process.env.SYNC_INTERVAL) || 60
        }
      };

      res.json(syncStatus);
    } catch (error) {
      logger.error('同步状态查询失败', { error: error.message });
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  });

  app.post('/api/sync/trigger', ...auth, async (req, res) => {
    try {
      logger.info('手动触发同步');

      if (syncService.isSyncing) {
        return res.json({
          success: false,
          error: '已有同步任务正在运行'
        });
      }

      const loggedInAccounts = multiAccountManager.getLoggedInAccounts();

      if (loggedInAccounts.length === 0) {
        return res.json({
          success: false,
          error: '没有已登录的账户，请先登录账户'
        });
      }

      syncService.syncAllAgents().then(syncResult => {
        if (syncResult.success) {
          logger.info('手动同步完成', {
            agents: syncResult.totalAgents,
            messages: syncResult.totalRecords
          });
        } else {
          logger.error('手动同步失败', { error: syncResult.error });
        }
      }).catch(syncError => {
        logger.error('手动同步异常', { error: syncError.message });
      });

      return res.json({
        success: true,
        message: '同步任务已启动'
      });

    } catch (error) {
      logger.error('触发同步失败', { error: error.message });
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  });

  app.get('/api/sync/progress', ...auth, async (req, res) => {
    try {
      const progress = syncService.isSyncing ? {
        isSyncing: true,
        total: syncService.syncProgress.total || 0,
        completed: syncService.syncProgress.completed || 0,
        failed: syncService.syncProgress.failed || 0,
        currentAgent: syncService.syncProgress.currentAgent || null,
        percent: syncService.syncProgress.total > 0
          ? Math.round(((syncService.syncProgress.completed + syncService.syncProgress.failed) / syncService.syncProgress.total) * 100)
          : 0
      } : {
        isSyncing: false,
        total: 0,
        completed: 0,
        failed: 0,
        currentAgent: null,
        percent: 0
      };

      res.json({ success: true, progress });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get('/api/database/stats', ...auth, async (req, res) => {
    try {
      logger.info('数据库统计查询');

      const dbStats = getDatabaseStats();
      const integrityCheck = checkDatabaseIntegrity();
      const syncStats = syncLogDAO.getSyncStats({ days: 30 });

      const stats = {
        success: true,
        timestamp: new Date().toISOString(),
        database: {
          path: dbStats.path,
          version: dbStats.version,
          fileSize: dbStats.fileSize,
          fileSizeFormatted: `${Math.round(dbStats.fileSize / 1024)} KB`,
          lastModified: dbStats.lastModified,
          tables: dbStats.tables,
          integrity: integrityCheck.success ? 'ok' : 'failed'
        },
        sync: {
          totalSyncs: syncStats.reduce((sum, s) => sum + s.total_count, 0),
          successSyncs: syncStats.reduce((sum, s) => sum + s.success_count, 0),
          failedSyncs: syncStats.reduce((sum, s) => sum + s.failed_count, 0),
          details: syncStats
        }
      };

      res.json(stats);
    } catch (error) {
      logger.error('数据库统计查询失败', { error: error.message });
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  });

  app.post('/api/database/backup', ...auth, async (req, res) => {
    try {
      logger.info('数据库备份请求');

      const { createBackup, listBackups } = require('../database/migration');

      const dbPath = getDatabasePath();

      if (!fs.existsSync(dbPath)) {
        return res.json({
          success: false,
          error: '数据库文件不存在'
        });
      }

      const backupResult = createBackup(dbPath);

      if (backupResult.success) {
        const backupDir = path.join(path.dirname(dbPath), 'backups');
        const backups = listBackups(backupDir);

        logger.info('数据库备份成功', { backupPath: backupResult.path });

        res.json({
          success: true,
          message: '数据库备份成功',
          backup: {
            path: backupResult.path,
            filename: path.basename(backupResult.path),
            size: fs.statSync(backupResult.path).size,
            createdAt: new Date().toISOString()
          },
          totalBackups: backups.length
        });
      } else {
        logger.error('数据库备份失败', { error: backupResult.error });
        res.json({
          success: false,
          error: backupResult.error
        });
      }
    } catch (error) {
      logger.error('数据库备份失败', { error: error.message });
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  });

  app.get('/api/database/backups', ...auth, (req, res) => {
    try {
      const { listBackups } = require('../database/migration');

      const dbPath = getDatabasePath();
      const backupDir = path.join(path.dirname(dbPath), 'backups');
      const backups = listBackups(backupDir);

      res.json({
        success: true,
        backups
      });
    } catch (error) {
      logger.error('获取备份列表失败', { error: error.message });
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  });

  app.post('/api/database/restore', ...auth, (req, res) => {
    try {
      const { backupFile } = req.body;

      if (!backupFile) {
        return res.json({
          success: false,
          error: '未指定备份文件'
        });
      }

      const { restoreBackup } = require('../database/migration');

      const dbPath = getDatabasePath();
      const backupDir = path.join(path.dirname(dbPath), 'backups');
      const backupPath = path.join(backupDir, backupFile);

      logger.info('数据库恢复请求', { backupPath });

      const result = restoreBackup(dbPath, backupPath);

      if (result.success) {
        logger.info('数据库恢复成功', { backupPath });
        res.json({
          success: true,
          message: '数据库恢复成功'
        });
      } else {
        logger.error('数据库恢复失败', { error: result.error });
        res.json({
          success: false,
          error: result.error
        });
      }
    } catch (error) {
      logger.error('数据库恢复失败', { error: error.message });
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  });

  app.post('/api/database/clear-all-data', ...auth, (req, res) => {
    try {
      const { getDatabase } = require('../database/init');

      const db = getDatabase();

      const tables = ['chat_records', 'chat_topics', 'analysis_results', 'sync_logs', 'agents', 'sessions'];
      let deletedCount = 0;

      db.exec('PRAGMA foreign_keys = OFF');

      const deleteCounts = {};
      tables.forEach(table => {
        const count = db.prepare(`SELECT COUNT(*) as count FROM ${table}`).get();
        deleteCounts[table] = count.count;
        deletedCount += count.count;
      });

      tables.forEach(table => {
        db.exec(`DELETE FROM ${table}`);
      });

      db.exec('PRAGMA foreign_keys = ON');

      db.exec('VACUUM');

      logger.info('数据库一键清除完成', { deletedCount, details: deleteCounts });

      res.json({
        success: true,
        message: '所有数据已清除完成',
        deletedCount,
        details: deleteCounts
      });
    } catch (error) {
      logger.error('清除数据库数据失败', { error: error.message });
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  });

  app.get('/api/accounts', ...auth, async (req, res) => {
    try {
      logger.info('查询多账户列表');
      const statuses = await multiAccountManager.getAllAccountStatuses();
      res.json({
        success: true,
        accounts: statuses,
        total: statuses.length,
        loggedInCount: statuses.filter(a => a.isLoggedIn).length
      });
    } catch (error) {
      logger.error('查询多账户列表失败', { error: error.message });
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  });

  app.get('/api/accounts/status', ...auth, async (req, res) => {
    try {
      const statuses = await multiAccountManager.getAllAccountStatuses();
      const summary = {
        total: statuses.length,
        loggedIn: statuses.filter(a => a.isLoggedIn).length,
        loggingIn: statuses.filter(a => a.isLoggingIn).length,
        expired: statuses.filter(a => a.status === AccountStatus.SESSION_EXPIRED).length,
        error: statuses.filter(a => a.status === AccountStatus.ERROR).length,
        offline: statuses.filter(a => a.status === AccountStatus.LOGGED_OUT || a.status === AccountStatus.OFFLINE).length
      };
      res.json({
        success: true,
        summary,
        accounts: statuses,
        checkedAt: new Date().toISOString()
      });
    } catch (error) {
      logger.error('查询账户状态失败', { error: error.message });
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  });

  app.post('/api/accounts/login', ...auth, async (req, res) => {
    try {
      const { username } = req.body;

      if (!username) {
        return res.json({
          success: false,
          error: '未指定用户名'
        });
      }

      logger.info('单账户登录请求', { username });

      const result = await multiAccountManager.loginAccount(username);

      if (result.success) {
        logger.info('单账户登录成功', { username });
        res.json({
          success: true,
          message: `账户 ${username} 登录成功`,
          username: result.username
        });
      } else {
        logger.warn('单账户登录失败', { username, error: result.error });
        res.json({
          success: false,
          error: result.error
        });
      }
    } catch (error) {
      logger.error('单账户登录异常', { error: error.message });
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  });

  app.post('/api/accounts/login-all', ...auth, async (req, res) => {
    try {
      logger.info('一键登录所有账户');

      res.json({
        success: true,
        message: '批量登录已启动，请稍后查看结果',
        total: multiAccountManager.accounts.size
      });

      multiAccountManager.loginAll().then(result => {
        logger.info('批量登录完成', {
          total: result.total,
          success: result.successCount,
          failed: result.failCount
        });
      }).catch(error => {
        logger.error('批量登录异常', { error: error.message });
      });
    } catch (error) {
      logger.error('启动批量登录失败', { error: error.message });
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  });

  app.post('/api/accounts/login-all-sync', ...auth, async (req, res) => {
    try {
      logger.info('一键登录所有账户（同步等待）');
      const result = await multiAccountManager.loginAll();
      res.json({
        success: result.success,
        message: `批量登录完成：成功 ${result.successCount}/${result.total}`,
        total: result.total,
        successCount: result.successCount,
        failCount: result.failCount,
        results: result.results
      });
    } catch (error) {
      logger.error('批量登录失败', { error: error.message });
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  });

  app.post('/api/accounts/logout', ...auth, async (req, res) => {
    try {
      const { username } = req.body;

      if (!username) {
        return res.json({
          success: false,
          error: '未指定用户名'
        });
      }

      logger.info('单账户登出请求', { username });

      const result = await multiAccountManager.logoutAccount(username);

      if (result.success) {
        res.json({
          success: true,
          message: `账户 ${username} 已登出`
        });
      } else {
        res.json({
          success: false,
          error: result.error
        });
      }
    } catch (error) {
      logger.error('单账户登出失败', { error: error.message });
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  });

  app.post('/api/accounts/relogin', ...auth, async (req, res) => {
    try {
      const { username } = req.body;

      if (!username) {
        return res.json({
          success: false,
          error: '未指定用户名'
        });
      }

      logger.info('单账户重新登录请求', { username });

      const result = await multiAccountManager.reloginAccount(username);

      if (result.success) {
        res.json({
          success: true,
          message: `账户 ${username} 重新登录成功`,
          username: result.username
        });
      } else {
        res.json({
          success: false,
          error: result.error
        });
      }
    } catch (error) {
      logger.error('单账户重新登录失败', { error: error.message });
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  });

  app.get('/api/config', ...auth, (req, res) => {
    try {
      const config = {
        syncInterval: parseInt(process.env.SYNC_INTERVAL) || 60,
        syncEnabled: process.env.SYNC_ENABLED === 'true',
        autoLoginOnStart: process.env.AUTO_LOGIN_ON_START !== 'false',
        autoSyncOnStart: process.env.AUTO_SYNC_ON_START !== 'false'
      };

      res.json({
        success: true,
        config
      });
    } catch (error) {
      logger.error('获取配置失败', { error: error.message });
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  });

  app.post('/api/config', ...auth, (req, res) => {
    try {
      logger.info('保存配置请求');

      const { syncInterval, syncEnabled, autoLoginOnStart, autoSyncOnStart } = req.body;

      const envPath = path.join(PROJECT_ROOT, '.env');
      let envContent = '';

      if (fs.existsSync(envPath)) {
        envContent = fs.readFileSync(envPath, 'utf8');
      }

      const lines = envContent.split('\n');
      const configKeys = ['SYNC_INTERVAL', 'SYNC_ENABLED', 'AUTO_LOGIN_ON_START', 'AUTO_SYNC_ON_START'];
      const updatedKeys = new Set();

      const newLines = lines.map(line => {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) return line;

        const match = trimmed.match(/^([^#=]+)=(.*)$/);
        if (match) {
          const key = match[1].trim();
          if (configKeys.includes(key)) {
            updatedKeys.add(key);
            if (key === 'SYNC_INTERVAL' && syncInterval !== undefined) {
              process.env.SYNC_INTERVAL = String(syncInterval);
              return `${key}=${syncInterval}`;
            }
            if (key === 'SYNC_ENABLED' && syncEnabled !== undefined) {
              const value = syncEnabled ? 'true' : 'false';
              process.env.SYNC_ENABLED = value;
              return `${key}=${value}`;
            }
            if (key === 'AUTO_LOGIN_ON_START' && autoLoginOnStart !== undefined) {
              const value = autoLoginOnStart ? 'true' : 'false';
              process.env.AUTO_LOGIN_ON_START = value;
              return `${key}=${value}`;
            }
            if (key === 'AUTO_SYNC_ON_START' && autoSyncOnStart !== undefined) {
              const value = autoSyncOnStart ? 'true' : 'false';
              process.env.AUTO_SYNC_ON_START = value;
              return `${key}=${value}`;
            }
          }
        }
        return line;
      });

      const additions = [];
      if (!updatedKeys.has('SYNC_INTERVAL') && syncInterval !== undefined) {
        process.env.SYNC_INTERVAL = String(syncInterval);
        additions.push(`SYNC_INTERVAL=${syncInterval}`);
      }
      if (!updatedKeys.has('SYNC_ENABLED') && syncEnabled !== undefined) {
        const value = syncEnabled ? 'true' : 'false';
        process.env.SYNC_ENABLED = value;
        additions.push(`SYNC_ENABLED=${value}`);
      }
      if (!updatedKeys.has('AUTO_LOGIN_ON_START') && autoLoginOnStart !== undefined) {
        const value = autoLoginOnStart ? 'true' : 'false';
        process.env.AUTO_LOGIN_ON_START = value;
        additions.push(`AUTO_LOGIN_ON_START=${value}`);
      }
      if (!updatedKeys.has('AUTO_SYNC_ON_START') && autoSyncOnStart !== undefined) {
        const value = autoSyncOnStart ? 'true' : 'false';
        process.env.AUTO_SYNC_ON_START = value;
        additions.push(`AUTO_SYNC_ON_START=${value}`);
      }

      let finalContent = newLines.join('\n');
      if (additions.length > 0) {
        if (!finalContent.endsWith('\n')) {
          finalContent += '\n';
        }
        finalContent += additions.join('\n') + '\n';
      }

      fs.writeFileSync(envPath, finalContent, 'utf8');

      logger.info('配置保存成功', {
        syncInterval,
        syncEnabled,
        autoLoginOnStart,
        autoSyncOnStart
      });

      res.json({
        success: true,
        message: '配置保存成功',
        config: {
          syncInterval: parseInt(process.env.SYNC_INTERVAL) || 60,
          syncEnabled: process.env.SYNC_ENABLED === 'true',
          autoLoginOnStart: process.env.AUTO_LOGIN_ON_START !== 'false',
          autoSyncOnStart: process.env.AUTO_SYNC_ON_START !== 'false'
        }
      });
    } catch (error) {
      logger.error('保存配置失败', { error: error.message });
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  });

  app.post('/api/service/restart', ...auth, (req, res) => {
    try {
      logger.info('服务重启请求');

      res.json({
        success: true,
        message: '服务正在重启...'
      });

      setTimeout(() => {
        const { spawn } = require('child_process');
        const serverPath = path.join(PROJECT_ROOT, 'server.js');

        const child = spawn('node', [serverPath], {
          detached: true,
          stdio: 'inherit',
          cwd: PROJECT_ROOT,
          shell: true
        });

        child.unref();

        logger.info('服务重启中，新进程已启动');

        setTimeout(() => {
          process.exit(0);
        }, 1000);
      }, 500);
    } catch (error) {
      logger.error('服务重启失败', { error: error.message });
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  });

  app.post('/api/service/stop', ...auth, (req, res) => {
    try {
      logger.info('服务停止请求');

      res.json({
        success: true,
        message: '服务正在停止...'
      });

      setTimeout(() => {
        logger.info('服务停止中');
        process.exit(0);
      }, 500);
    } catch (error) {
      logger.error('服务停止失败', { error: error.message });
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  });
}

module.exports = { registerAdminRoutes };
