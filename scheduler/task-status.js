const fs = require('fs');
const path = require('path');
const { logger } = require('../logger');

const STATUS_DIR = path.join(__dirname, '..', 'data', 'task-status');
const MAX_HISTORY_SIZE = 1000;

const TaskStatus = {
  PENDING: 'pending',
  RUNNING: 'running',
  COMPLETED: 'completed',
  FAILED: 'failed',
  RETRYING: 'retrying',
  STOPPED: 'stopped'
};

class TaskStatusManager {
  constructor() {
    this.statusDir = STATUS_DIR;
    this.statusCache = new Map();
    this.ensureStatusDir();
  }

  ensureStatusDir() {
    if (!fs.existsSync(this.statusDir)) {
      fs.mkdirSync(this.statusDir, { recursive: true });
    }
  }

  getStatusFilePath(taskId) {
    return path.join(this.statusDir, `${taskId}.json`);
  }

  createTaskStatus(taskId, taskConfig) {
    const now = new Date().toISOString();
    const status = {
      taskId,
      name: taskConfig.name || taskId,
      description: taskConfig.description || '',
      cronExpression: taskConfig.cronExpression,
      status: TaskStatus.PENDING,
      createdAt: now,
      updatedAt: now,
      lastRunAt: null,
      nextRunAt: null,
      lastResult: null,
      error: null,
      retryCount: 0,
      maxRetries: taskConfig.maxRetries || 3,
      retryDelay: taskConfig.retryDelay || 5000,
      executionHistory: [],
      statistics: {
        totalRuns: 0,
        successfulRuns: 0,
        failedRuns: 0,
        averageDuration: 0,
        totalDuration: 0
      }
    };

    this.saveStatus(taskId, status);
    this.statusCache.set(taskId, status);
    
    logger.info('任务状态已创建', { taskId, name: status.name });
    return status;
  }

  updateStatus(taskId, updates) {
    const currentStatus = this.getStatus(taskId);
    if (!currentStatus) {
      logger.warn('更新状态失败：任务不存在', { taskId });
      return null;
    }

    const updatedStatus = {
      ...currentStatus,
      ...updates,
      updatedAt: new Date().toISOString()
    };

    this.saveStatus(taskId, updatedStatus);
    this.statusCache.set(taskId, updatedStatus);
    
    return updatedStatus;
  }

  getStatus(taskId) {
    if (this.statusCache.has(taskId)) {
      return this.statusCache.get(taskId);
    }

    const filePath = this.getStatusFilePath(taskId);
    if (!fs.existsSync(filePath)) {
      return null;
    }

    try {
      const content = fs.readFileSync(filePath, 'utf8');
      const status = JSON.parse(content);
      this.statusCache.set(taskId, status);
      return status;
    } catch (error) {
      logger.error('读取任务状态失败', { taskId, error: error.message });
      return null;
    }
  }

  saveStatus(taskId, status) {
    const filePath = this.getStatusFilePath(taskId);
    try {
      fs.writeFileSync(filePath, JSON.stringify(status, null, 2));
    } catch (error) {
      logger.error('保存任务状态失败', { taskId, error: error.message });
    }
  }

  deleteStatus(taskId) {
    const filePath = this.getStatusFilePath(taskId);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
    this.statusCache.delete(taskId);
    logger.info('任务状态已删除', { taskId });
  }

  recordExecution(taskId, result) {
    const status = this.getStatus(taskId);
    if (!status) return;

    const now = new Date();
    const executionRecord = {
      timestamp: now.toISOString(),
      status: result.success ? TaskStatus.COMPLETED : TaskStatus.FAILED,
      duration: result.duration || 0,
      error: result.error || null,
      result: result.data || null
    };

    const history = status.executionHistory || [];
    history.push(executionRecord);
    
    if (history.length > MAX_HISTORY_SIZE) {
      history.splice(0, history.length - MAX_HISTORY_SIZE);
    }

    const stats = status.statistics;
    stats.totalRuns++;
    if (result.success) {
      stats.successfulRuns++;
    } else {
      stats.failedRuns++;
    }
    stats.totalDuration += executionRecord.duration;
    stats.averageDuration = stats.totalDuration / stats.totalRuns;

    this.updateStatus(taskId, {
      lastRunAt: now.toISOString(),
      lastResult: result,
      error: result.error || null,
      executionHistory: history,
      statistics: stats
    });
  }

  setRunning(taskId) {
    return this.updateStatus(taskId, {
      status: TaskStatus.RUNNING,
      lastRunStart: new Date().toISOString()
    });
  }

  setCompleted(taskId, result) {
    return this.updateStatus(taskId, {
      status: TaskStatus.COMPLETED,
      lastResult: result,
      error: null,
      retryCount: 0
    });
  }

  setFailed(taskId, error, retryCount = 0) {
    const status = retryCount > 0 ? TaskStatus.RETRYING : TaskStatus.FAILED;
    return this.updateStatus(taskId, {
      status,
      error: error.message || error,
      retryCount
    });
  }

  setStopped(taskId) {
    return this.updateStatus(taskId, {
      status: TaskStatus.STOPPED
    });
  }

  setNextRun(taskId, nextRunAt) {
    return this.updateStatus(taskId, {
      nextRunAt: nextRunAt ? nextRunAt.toISOString() : null
    });
  }

  incrementRetry(taskId) {
    const status = this.getStatus(taskId);
    if (!status) return null;
    
    const newRetryCount = (status.retryCount || 0) + 1;
    return this.updateStatus(taskId, {
      retryCount: newRetryCount,
      status: newRetryCount < status.maxRetries ? TaskStatus.RETRYING : TaskStatus.FAILED
    });
  }

  canRetry(taskId) {
    const status = this.getStatus(taskId);
    if (!status) return false;
    
    return (status.retryCount || 0) < (status.maxRetries || 3);
  }

  getAllTaskStatuses() {
    const statuses = [];
    
    if (!fs.existsSync(this.statusDir)) {
      return statuses;
    }

    const files = fs.readdirSync(this.statusDir)
      .filter(f => f.endsWith('.json'));

    for (const file of files) {
      const taskId = file.replace('.json', '');
      const status = this.getStatus(taskId);
      if (status) {
        statuses.push(status);
      }
    }

    return statuses;
  }

  getTaskStatistics(taskId) {
    const status = this.getStatus(taskId);
    if (!status) return null;

    return {
      taskId,
      name: status.name,
      status: status.status,
      totalRuns: status.statistics.totalRuns,
      successfulRuns: status.statistics.successfulRuns,
      failedRuns: status.statistics.failedRuns,
      successRate: status.statistics.totalRuns > 0 
        ? (status.statistics.successfulRuns / status.statistics.totalRuns * 100).toFixed(2) + '%'
        : '0%',
      averageDuration: status.statistics.averageDuration,
      lastRunAt: status.lastRunAt,
      nextRunAt: status.nextRunAt
    };
  }

  clearHistory(taskId) {
    return this.updateStatus(taskId, {
      executionHistory: [],
      statistics: {
        totalRuns: 0,
        successfulRuns: 0,
        failedRuns: 0,
        averageDuration: 0,
        totalDuration: 0
      }
    });
  }
}

const taskStatusManager = new TaskStatusManager();

module.exports = {
  TaskStatusManager,
  taskStatusManager,
  TaskStatus
};
