const fs = require('fs');
const path = require('path');

const LOG_DIR = path.join(__dirname, 'logs');
const MAX_LOG_SIZE = 10 * 1024 * 1024;
const MAX_LOG_FILES = 30;

const LogLevel = {
  DEBUG: 'DEBUG',
  INFO: 'INFO',
  WARN: 'WARN',
  ERROR: 'ERROR',
  AUDIT: 'AUDIT'
};

const OperationType = {
  LOGIN: 'LOGIN',
  LOGOUT: 'LOGOUT',
  DATA_ACCESS: 'DATA_ACCESS',
  DATA_MODIFY: 'DATA_MODIFY',
  DATA_DELETE: 'DATA_DELETE',
  SESSION_CREATE: 'SESSION_CREATE',
  SESSION_DESTROY: 'SESSION_DESTROY',
  API_CALL: 'API_CALL',
  ANALYSIS: 'ANALYSIS',
  CHAT: 'CHAT',
  SYSTEM: 'SYSTEM'
};

class Logger {
  constructor() {
    this.logDir = LOG_DIR;
    this.ensureLogDir();
    this.logRotationCheck();
  }

  ensureLogDir() {
    if (!fs.existsSync(this.logDir)) {
      fs.mkdirSync(this.logDir, { recursive: true });
    }
  }

  getLogFilePath(level = 'info') {
    const date = new Date().toISOString().split('T')[0];
    return path.join(this.logDir, `${level}-${date}.log`);
  }

  logRotationCheck() {
    try {
      const files = fs.readdirSync(this.logDir)
        .filter(f => f.endsWith('.log'))
        .map(f => ({
          name: f,
          path: path.join(this.logDir, f),
          stats: fs.statSync(path.join(this.logDir, f))
        }));

      files.forEach(file => {
        if (file.stats.size > MAX_LOG_SIZE) {
          const backupPath = file.path + '.old';
          if (fs.existsSync(backupPath)) {
            fs.unlinkSync(backupPath);
          }
          fs.renameSync(file.path, backupPath);
        }
      });

      if (files.length > MAX_LOG_FILES) {
        const sortedFiles = files.sort((a, b) => a.stats.mtime - b.stats.mtime);
        for (let i = 0; i < sortedFiles.length - MAX_LOG_FILES; i++) {
          fs.unlinkSync(sortedFiles[i].path);
        }
      }
    } catch (error) {
      console.error('[Logger] 日志轮转检查失败:', error.message);
    }
  }

  formatLog(level, message, context = {}) {
    const timestamp = new Date().toISOString();
    const logEntry = {
      timestamp,
      level,
      message,
      ...context
    };
    return JSON.stringify(logEntry);
  }

  writeLog(level, message, context = {}) {
    try {
      const logLine = this.formatLog(level, message, context) + '\n';
      const logFile = this.getLogFilePath(level.toLowerCase());
      fs.appendFileSync(logFile, logLine);
    } catch (error) {
      console.error('[Logger] 写入日志失败:', error.message);
    }
  }

  debug(message, context = {}) {
    this.writeLog(LogLevel.DEBUG, message, context);
  }

  info(message, context = {}) {
    this.writeLog(LogLevel.INFO, message, context);
    console.log(`[INFO] ${message}`, context);
  }

  warn(message, context = {}) {
    this.writeLog(LogLevel.WARN, message, context);
    console.warn(`[WARN] ${message}`, context);
  }

  error(message, context = {}) {
    this.writeLog(LogLevel.ERROR, message, context);
    console.error(`[ERROR] ${message}`, context);
  }

  audit(operation, userId, details = {}) {
    const context = {
      operation,
      userId,
      ipAddress: details.ipAddress || 'unknown',
      userAgent: details.userAgent || 'unknown',
      timestamp: new Date().toISOString(),
      ...details
    };

    this.writeLog(LogLevel.AUDIT, `Operation: ${operation}`, context);
    console.log(`[AUDIT] ${operation} by ${userId}`, details);
  }

  logApiCall(endpoint, method, userId, statusCode, duration, details = {}) {
    this.audit(OperationType.API_CALL, userId, {
      endpoint,
      method,
      statusCode,
      duration: `${duration}ms`,
      ...details
    });
  }

  logDataAccess(resourceType, resourceId, userId, action, details = {}) {
    this.audit(OperationType.DATA_ACCESS, userId, {
      resourceType,
      resourceId,
      action,
      ...details
    });
  }

  logSessionEvent(eventType, userId, sessionId, details = {}) {
    const operation = eventType === 'create' ? OperationType.SESSION_CREATE : OperationType.SESSION_DESTROY;
    this.audit(operation, userId, {
      sessionId,
      eventType,
      ...details
    });
  }

  getRecentLogs(options = {}) {
    const {
      level = 'info',
      lines = 100,
      startTime,
      endTime
    } = options;

    try {
      const logFile = this.getLogFilePath(level.toLowerCase());
      
      if (!fs.existsSync(logFile)) {
        return [];
      }

      const content = fs.readFileSync(logFile, 'utf8');
      const logLines = content.split('\n').filter(line => line.trim());
      
      let filteredLogs = logLines.map(line => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      }).filter(log => log !== null);

      if (startTime) {
        filteredLogs = filteredLogs.filter(log => new Date(log.timestamp) >= new Date(startTime));
      }

      if (endTime) {
        filteredLogs = filteredLogs.filter(log => new Date(log.timestamp) <= new Date(endTime));
      }

      return filteredLogs.slice(-lines);
    } catch (error) {
      console.error('[Logger] 读取日志失败:', error.message);
      return [];
    }
  }

  getAuditLogs(options = {}) {
    try {
      const auditFile = this.getLogFilePath('audit');
      
      if (!fs.existsSync(auditFile)) {
        return [];
      }

      const content = fs.readFileSync(auditFile, 'utf8');
      const logLines = content.split('\n').filter(line => line.trim());
      
      const logs = logLines.map(line => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      }).filter(log => log !== null);

      const limit = options.limit || 100;
      return logs.slice(-limit);
    } catch (error) {
      console.error('[Logger] 读取审计日志失败:', error.message);
      return [];
    }
  }

  clearOldLogs(daysToKeep = 30) {
    try {
      const cutoffDate = Date.now() - (daysToKeep * 24 * 60 * 60 * 1000);
      const files = fs.readdirSync(this.logDir);

      files.forEach(file => {
        if (!file.endsWith('.log')) return;

        const filePath = path.join(this.logDir, file);
        const stats = fs.statSync(filePath);

        if (stats.mtimeMs < cutoffDate) {
          fs.unlinkSync(filePath);
          console.log(`[Logger] 已清理旧日志文件：${file}`);
        }
      });

      return { success: true, message: '日志清理完成' };
    } catch (error) {
      console.error('[Logger] 清理日志失败:', error.message);
      return { success: false, error: error.message };
    }
  }
}

const logger = new Logger();

module.exports = {
  Logger,
  logger,
  LogLevel,
  OperationType
};
