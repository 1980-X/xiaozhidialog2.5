const cron = require('node-cron');
const { logger } = require('../logger');
const { taskStatusManager, TaskStatus } = require('./task-status');
const { taskRunner } = require('./task-runner');

class Scheduler {
  constructor() {
    this.tasks = new Map();
    this.cronJobs = new Map();
    this.isRunning = false;
  }

  registerTask(taskId, taskConfig) {
    if (this.tasks.has(taskId)) {
      logger.warn('任务已存在，将更新配置', { taskId });
      this.unregisterTask(taskId);
    }

    const config = {
      id: taskId,
      name: taskConfig.name || taskId,
      description: taskConfig.description || '',
      cronExpression: taskConfig.cronExpression,
      handler: taskConfig.handler,
      enabled: taskConfig.enabled !== false,
      timeout: taskConfig.timeout || 300000,
      maxRetries: taskConfig.maxRetries || 3,
      retryDelay: taskConfig.retryDelay || 5000,
      runImmediately: taskConfig.runImmediately || false,
      context: taskConfig.context || {}
    };

    this.tasks.set(taskId, config);
    taskStatusManager.createTaskStatus(taskId, config);

    logger.info('任务已注册', { 
      taskId, 
      name: config.name,
      cron: config.cronExpression 
    });

    if (config.enabled && this.isRunning) {
      this.scheduleTask(taskId);
    }

    return config;
  }

  unregisterTask(taskId) {
    this.stopTask(taskId);
    this.tasks.delete(taskId);
    taskStatusManager.deleteStatus(taskId);
    logger.info('任务已注销', { taskId });
  }

  scheduleTask(taskId) {
    const task = this.tasks.get(taskId);
    if (!task) {
      logger.error('调度失败：任务不存在', { taskId });
      return false;
    }

    if (!task.enabled) {
      logger.info('任务已禁用，跳过调度', { taskId });
      return false;
    }

    if (!cron.validate(task.cronExpression)) {
      logger.error('无效的 cron 表达式', { 
        taskId, 
        cronExpression: task.cronExpression 
      });
      return false;
    }

    if (this.cronJobs.has(taskId)) {
      this.cronJobs.get(taskId).stop();
    }

    const cronJob = cron.schedule(task.cronExpression, async () => {
      await this.executeTask(taskId);
    }, {
      scheduled: true,
      timezone: 'Asia/Shanghai'
    });

    this.cronJobs.set(taskId, cronJob);

    const nextRun = this.getNextRunTime(task.cronExpression);
    taskStatusManager.setNextRun(taskId, nextRun);

    logger.info('任务已调度', { 
      taskId, 
      cron: task.cronExpression,
      nextRun: nextRun?.toISOString()
    });

    return true;
  }

  async executeTask(taskId) {
    const task = this.tasks.get(taskId);
    if (!task) {
      logger.error('执行失败：任务不存在', { taskId });
      return { success: false, error: '任务不存在' };
    }

    if (taskRunner.isTaskRunning(taskId)) {
      logger.warn('任务正在运行中，跳过本次执行', { taskId });
      return { success: false, error: '任务正在运行中' };
    }

    const result = await taskRunner.runWithRetry(taskId, task.handler, {
      ...task.context,
      timeout: task.timeout
    });

    const nextRun = this.getNextRunTime(task.cronExpression);
    taskStatusManager.setNextRun(taskId, nextRun);

    return result;
  }

  stopTask(taskId) {
    if (this.cronJobs.has(taskId)) {
      this.cronJobs.get(taskId).stop();
      this.cronJobs.delete(taskId);
      taskStatusManager.setStopped(taskId);
      logger.info('任务已停止', { taskId });
      return true;
    }
    return false;
  }

  startTask(taskId) {
    const task = this.tasks.get(taskId);
    if (!task) {
      logger.error('启动失败：任务不存在', { taskId });
      return false;
    }

    task.enabled = true;
    return this.scheduleTask(taskId);
  }

  enableTask(taskId) {
    const task = this.tasks.get(taskId);
    if (!task) return false;
    
    task.enabled = true;
    taskStatusManager.updateStatus(taskId, { status: TaskStatus.PENDING });
    return this.scheduleTask(taskId);
  }

  disableTask(taskId) {
    const task = this.tasks.get(taskId);
    if (!task) return false;
    
    task.enabled = false;
    this.stopTask(taskId);
    return true;
  }

  async runTaskNow(taskId) {
    const task = this.tasks.get(taskId);
    if (!task) {
      logger.error('立即执行失败：任务不存在', { taskId });
      return { success: false, error: '任务不存在' };
    }

    logger.info('手动触发任务执行', { taskId });
    return await this.executeTask(taskId);
  }

  start() {
    if (this.isRunning) {
      logger.warn('调度器已在运行中');
      return;
    }

    this.isRunning = true;
    
    for (const [taskId, task] of this.tasks) {
      if (task.enabled) {
        this.scheduleTask(taskId);
        
        if (task.runImmediately) {
          this.executeTask(taskId).catch(err => {
            logger.error('立即执行任务失败', { taskId, error: err.message });
          });
        }
      }
    }

    logger.info('调度器已启动', { 
      taskCount: this.tasks.size,
      scheduledCount: this.cronJobs.size 
    });
  }

  stop() {
    for (const [taskId, cronJob] of this.cronJobs) {
      cronJob.stop();
      taskStatusManager.setStopped(taskId);
    }
    
    this.cronJobs.clear();
    this.isRunning = false;
    
    logger.info('调度器已停止');
  }

  getNextRunTime(cronExpression) {
    try {
      const now = new Date();
      const nextDate = cron.schedule(cronExpression, () => {}, {
        scheduled: false
      }).nextDate();
      
      return nextDate ? nextDate.toJSDate() : null;
    } catch (error) {
      logger.error('获取下次运行时间失败', { 
        cronExpression, 
        error: error.message 
      });
      return null;
    }
  }

  getTask(taskId) {
    return this.tasks.get(taskId);
  }

  getAllTasks() {
    const tasks = [];
    for (const [taskId, task] of this.tasks) {
      const status = taskStatusManager.getStatus(taskId);
      tasks.push({
        id: taskId,
        name: task.name,
        description: task.description,
        cronExpression: task.cronExpression,
        enabled: task.enabled,
        status: status?.status || TaskStatus.PENDING,
        nextRunAt: status?.nextRunAt,
        lastRunAt: status?.lastRunAt
      });
    }
    return tasks;
  }

  getTaskStatus(taskId) {
    return taskStatusManager.getStatus(taskId);
  }

  getTaskStatistics(taskId) {
    return taskStatusManager.getTaskStatistics(taskId);
  }

  getRunningTasks() {
    return taskRunner.getRunningTasks();
  }

  getSchedulerStatus() {
    return {
      isRunning: this.isRunning,
      totalTasks: this.tasks.size,
      scheduledTasks: this.cronJobs.size,
      runningTasks: taskRunner.getRunningTasks().length,
      tasks: this.getAllTasks()
    };
  }

  updateTaskConfig(taskId, updates) {
    const task = this.tasks.get(taskId);
    if (!task) {
      logger.error('更新配置失败：任务不存在', { taskId });
      return false;
    }

    const wasScheduled = this.cronJobs.has(taskId);
    
    if (wasScheduled) {
      this.stopTask(taskId);
    }

    Object.assign(task, updates);
    
    taskStatusManager.updateStatus(taskId, {
      name: task.name,
      description: task.description,
      cronExpression: task.cronExpression,
      maxRetries: task.maxRetries,
      retryDelay: task.retryDelay
    });

    if (wasScheduled && task.enabled) {
      this.scheduleTask(taskId);
    }

    logger.info('任务配置已更新', { taskId, updates });
    return true;
  }
}

const scheduler = new Scheduler();

module.exports = {
  Scheduler,
  scheduler,
  TaskStatus
};
