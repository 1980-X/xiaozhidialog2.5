const { logger } = require('../logger');
const { taskStatusManager, TaskStatus } = require('./task-status');

class TaskRunner {
  constructor() {
    this.runningTasks = new Map();
    this.taskTimeouts = new Map();
  }

  async runTask(taskId, taskFn, context = {}) {
    const startTime = Date.now();
    const runId = `${taskId}-${startTime}`;
    
    logger.info('开始执行任务', { taskId, runId });
    
    taskStatusManager.setRunning(taskId);
    this.runningTasks.set(runId, {
      taskId,
      startTime,
      context
    });

    try {
      const timeout = context.timeout || 300000;
      const result = await this.executeWithTimeout(taskFn, timeout, context);
      
      const duration = Date.now() - startTime;
      const successResult = {
        success: true,
        data: result,
        duration,
        runId
      };

      taskStatusManager.recordExecution(taskId, successResult);
      taskStatusManager.setCompleted(taskId, result);
      
      logger.info('任务执行成功', { 
        taskId, 
        runId, 
        duration: `${duration}ms` 
      });

      return successResult;
    } catch (error) {
      const duration = Date.now() - startTime;
      const failResult = {
        success: false,
        error: error.message,
        duration,
        runId
      };

      taskStatusManager.recordExecution(taskId, failResult);
      
      logger.error('任务执行失败', { 
        taskId, 
        runId, 
        error: error.message,
        duration: `${duration}ms`
      });

      return failResult;
    } finally {
      this.runningTasks.delete(runId);
    }
  }

  async executeWithTimeout(taskFn, timeout, context) {
    return new Promise(async (resolve, reject) => {
      const timeoutId = setTimeout(() => {
        reject(new Error(`任务执行超时 (${timeout}ms)`));
      }, timeout);

      try {
        const result = await taskFn(context);
        clearTimeout(timeoutId);
        resolve(result);
      } catch (error) {
        clearTimeout(timeoutId);
        reject(error);
      }
    });
  }

  async runWithRetry(taskId, taskFn, context = {}) {
    const status = taskStatusManager.getStatus(taskId);
    if (!status) {
      throw new Error(`任务不存在: ${taskId}`);
    }

    let lastResult = await this.runTask(taskId, taskFn, context);
    
    if (!lastResult.success && status.maxRetries > 0) {
      let retryCount = 0;
      
      while (retryCount < status.maxRetries && !lastResult.success) {
        retryCount++;
        
        logger.info('准备重试任务', { 
          taskId, 
          retryCount, 
          maxRetries: status.maxRetries,
          delay: `${status.retryDelay}ms`
        });

        taskStatusManager.incrementRetry(taskId);
        
        await this.delay(status.retryDelay);
        
        lastResult = await this.runTask(taskId, taskFn, {
          ...context,
          retryCount,
          isRetry: true
        });
      }

      if (!lastResult.success) {
        taskStatusManager.setFailed(taskId, new Error('重试次数已用尽'), retryCount);
        logger.error('任务重试失败，已达到最大重试次数', { 
          taskId, 
          retryCount 
        });
      }
    }

    return lastResult;
  }

  delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  isTaskRunning(taskId) {
    for (const [runId, task] of this.runningTasks) {
      if (runId.startsWith(taskId)) {
        return true;
      }
    }
    return false;
  }

  getRunningTasks() {
    const running = [];
    for (const [runId, task] of this.runningTasks) {
      running.push({
        runId,
        taskId: task.taskId,
        startTime: task.startTime,
        duration: Date.now() - task.startTime
      });
    }
    return running;
  }

  cancelTask(runId) {
    const task = this.runningTasks.get(runId);
    if (task) {
      this.runningTasks.delete(runId);
      taskStatusManager.setStopped(task.taskId);
      logger.info('任务已取消', { runId, taskId: task.taskId });
      return true;
    }
    return false;
  }

  getTaskProgress(taskId) {
    const status = taskStatusManager.getStatus(taskId);
    if (!status) return null;

    const running = this.isTaskRunning(taskId);
    
    return {
      taskId,
      name: status.name,
      status: status.status,
      isRunning: running,
      lastRunAt: status.lastRunAt,
      nextRunAt: status.nextRunAt,
      retryCount: status.retryCount,
      maxRetries: status.maxRetries,
      statistics: status.statistics
    };
  }
}

const taskRunner = new TaskRunner();

module.exports = {
  TaskRunner,
  taskRunner
};
