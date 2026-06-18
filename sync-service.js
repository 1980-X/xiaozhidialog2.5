const { TopicDAO, RecordDAO } = require('./database/chat-dao');
const syncLogDAO = require('./database/sync-log-dao');
const { scheduler } = require('./scheduler');
const { logger } = require('./logger');
const { parseAccounts } = require('./multi-account-login');
const sessionDao = require('./database/session-dao');
const agentDao = require('./database/agent-dao');
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer');

const SYNC_TASK_ID = 'chat-sync-task';

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

class SyncService {
  constructor() {
    this.isSyncing = false;
    this.lastSyncResult = null;
    this.syncProgress = {
      total: 0,
      completed: 0,
      failed: 0,
      currentAgent: null
    };
  }

  /**
   * 获取指定用户的会话路径
   */
  getUserSessionPath(username) {
    const userPath = path.join(__dirname, 'session', username, 'session.json');
    if (fs.existsSync(userPath)) {
      return userPath;
    }
    const defaultPath = path.join(__dirname, 'session', 'session.json');
    if (fs.existsSync(defaultPath)) {
      return defaultPath;
    }
    return null;
  }

  /**
   * 为指定用户创建独立的浏览器上下文和页面
   * 优先从数据库读取会话，其次从文件
   */
  async createUserContext(browser, username) {
    let sessionData = null;
    let source = '';

    const dbSession = sessionDao.getLatestSession(username);
    if (dbSession && dbSession.status === 'active') {
      sessionData = {
        cookies: dbSession.cookies ? JSON.parse(dbSession.cookies) : [],
        localStorage: dbSession.local_storage ? JSON.parse(dbSession.local_storage) : {}
      };
      source = 'database';
    }

    if (!sessionData || sessionData.cookies.length === 0) {
      const userPath = path.join(__dirname, 'session', username, 'session.json');
      if (fs.existsSync(userPath)) {
        try {
          const fileData = JSON.parse(fs.readFileSync(userPath, 'utf8'));
          sessionData = {
            cookies: fileData.cookies || [],
            localStorage: fileData.localStorage || {}
          };
          source = 'file:' + userPath;
        } catch (e) {
          // ignore
        }
      }
    }

    if (!sessionData || sessionData.cookies.length === 0) {
      const defaultPath = path.join(__dirname, 'session', 'session.json');
      if (fs.existsSync(defaultPath)) {
        try {
          const fileData = JSON.parse(fs.readFileSync(defaultPath, 'utf8'));
          sessionData = {
            cookies: fileData.cookies || [],
            localStorage: fileData.localStorage || {}
          };
          source = 'default-file';
        } catch (e) {
          // ignore
        }
      }
    }

    if (!sessionData || sessionData.cookies.length === 0) {
      logger.warn(`用户 ${username} 没有可用的会话`);
      return null;
    }

    const hasToken = !!(sessionData.localStorage && sessionData.localStorage.token);
    console.log(`[调试] 用户 ${username} 会话来源: ${source}, cookies: ${sessionData.cookies.length}, 有token: ${hasToken}`);

    const context = await browser.createIncognitoBrowserContext();
    const page = await context.newPage();

    await page.setCookie(...sessionData.cookies);

    await page.goto('https://xiaozhi.me/', {
      waitUntil: 'domcontentloaded',
      timeout: 15000
    });

    if (sessionData.localStorage) {
      await page.evaluate((localStorageData) => {
        for (const [key, value] of Object.entries(localStorageData)) {
          try {
            localStorage.setItem(key, value);
          } catch (e) {
            // ignore
          }
        }
      }, sessionData.localStorage);
    }

    await sleep(1000);

    const tokenExists = await page.evaluate(() => {
      return !!localStorage.getItem('token');
    });
    console.log(`[调试] 用户 ${username} 注入后token存在: ${tokenExists}`);
    if (!tokenExists) {
      logger.warn(`用户 ${username} localStorage 中无 token`);
      await context.close();
      return null;
    }

    return { context, page, username, sessionData };
  }

  /**
   * 在指定用户的上下文中获取智能体列表
   */
  async getAgentsForUser(userContext) {
    const { page, username } = userContext;

    await page.goto('https://xiaozhi.me/console/agents', {
      waitUntil: 'domcontentloaded',
      timeout: 30000
    });

    await sleep(5000);

    const currentUrl = page.url();
    if (currentUrl.includes('/login')) {
      logger.warn(`用户 ${username} 会话已过期`);
      return [];
    }

    const agents = await page.evaluate(() => {
      const allCards = document.querySelectorAll('.ant-card');
      const agentsList = [];
      const seenIds = new Set();

      for (const card of allCards) {
        const href = card.querySelector('a')?.href || '';
        const agentIdMatch = href.match(/\/agents\/(\d+)/);
        const agentId = agentIdMatch ? agentIdMatch[1] : null;

        if (!agentId || seenIds.has(agentId)) continue;

        seenIds.add(agentId);

        let agentName = '';

        const titleSelectors = [
          '.ant-card-meta-title',
          '.ant-card-head-title',
          '.ant-typography',
          'h3', 'h4', 'h5'
        ];

        for (const selector of titleSelectors) {
          const titleEl = card.querySelector(selector);
          if (titleEl) {
            const text = titleEl.textContent.trim();
            if (text && text.length > 0 && text.length < 30 &&
                !text.includes('角色') && !text.includes('音色') && !text.includes('语言模型')) {
              agentName = text;
              break;
            }
          }
        }

        if (!agentName) {
          const links = card.querySelectorAll('a[href*="/agents/"]');
          for (const link of links) {
            const linkText = link.textContent.trim();
            if (linkText && linkText.length > 0 && linkText.length < 30 &&
                !linkText.includes('角色') && !linkText.includes('音色') && !linkText.includes('语言模型')) {
              agentName = linkText;
              break;
            }
          }
        }

        if (!agentName) {
          const fullText = card.textContent.trim();
          const lines = fullText.split('\n').map(l => l.trim()).filter(l => l);
          for (const line of lines) {
            if (line.length > 0 && line.length < 30 &&
                !line.includes('角色') && !line.includes('音色') && !line.includes('语言模型')) {
              agentName = line;
              break;
            }
          }
        }

        if (agentName) {
          agentsList.push({
            name: agentName,
            id: agentId,
            url: href
          });
        }
      }

      return agentsList;
    });

    logger.info(`用户 ${username}: 找到 ${agents.length} 个智能体`);
    if (agents.length === 0) {
      console.log(`账户 ${username} 没有找到智能体`);
    } else {
      console.log(`账户 ${username}: 找到 ${agents.length} 个智能体:`);
    }
    agents.forEach((agent, i) => {
      logger.info(`  [${i}] ${agent.name} (ID: ${agent.id})`);
      console.log(`  [${i}] ${agent.name} (ID: ${agent.id})`);
    });

    return agents.map(agent => ({ ...agent, username }));
  }

  /**
   * 使用指定用户的上下文提取聊天记录
   */
  async extractChatsWithUserContext(userContext, agentName, agentId) {
    const { page } = userContext;

    const agentUrl = `https://xiaozhi.me/console/agents/${agentId}/chats`;
    logger.info(`访问页面：${agentUrl}`);

    await page.goto(agentUrl, {
      waitUntil: 'domcontentloaded',
      timeout: 30000
    });

    await sleep(8000);

    const chatTopicsFromList = await page.evaluate(() => {
      const listItems = document.querySelectorAll('.ant-list-item');
      const topics = [];
      listItems.forEach((item, index) => {
        const text = item.textContent.trim();
        if (text && text.length > 0 && text.length < 100) {
          topics.push({
            index: index,
            topic: text,
            isSelected: item.classList.contains('selected')
          });
        }
      });
      return topics;
    });

    logger.info(`从列表中获取到 ${chatTopicsFromList.length} 个聊天主题`);

    if (chatTopicsFromList.length === 0) {
      logger.info(`${agentName} 没有聊天记录`);
      return { success: true, data: null };
    }

    const allTopics = [];

    for (let t = 0; t < chatTopicsFromList.length; t++) {
      const chatTopic = chatTopicsFromList[t];
      logger.info(`处理专题：${chatTopic.topic}`);

      if (!chatTopic.isSelected) {
        await page.evaluate((index) => {
          const listItems = document.querySelectorAll('.ant-list-item');
          if (listItems[index]) {
            listItems[index].click();
          }
        }, t);
        await sleep(2000);
      }

      const pageFullText = await page.evaluate(() => document.body.innerText);
      const pageLines = pageFullText.split('\n').map(l => l.trim()).filter(l => l);

      const topicIndex = pageLines.findIndex(line => line === chatTopic.topic);

      if (topicIndex === -1) {
        logger.info(`  未在页面中找到主题，跳过`);
        continue;
      }

      const chatLines = pageLines.slice(topicIndex);
      const currentConversation = {
        time: '',
        messages: []
      };

      let pendingRole = null;
      let firstTimeFound = false;
      const timeRegex = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}$/;

      for (let i = 1; i < chatLines.length; i++) {
        const line = chatLines[i];

        if (line.includes('音频数据') || line.includes('© 2025') ||
            line.includes('粤 ICP') || line.includes('chenlan@') ||
            line.includes('扫码商务') || line.includes('网信算备')) {
          continue;
        }

        if (timeRegex.test(line)) {
          if (!firstTimeFound) {
            currentConversation.time = line;
            firstTimeFound = true;
          }
          continue;
        }

        if (line === 'User' || line === 'AI' || line === 'Tool') {
          pendingRole = line;
          continue;
        }

        if (line.startsWith('以上内容由')) {
          continue;
        }

        if (line.length > 0 && line.length < 500) {
          const role = pendingRole || 'User';
          currentConversation.messages.push({
            role: role,
            content: line
          });
          pendingRole = null;
        }
      }

      if (currentConversation.messages.length > 0) {
        const topicData = {
          id: chatTopic.index + 1,
          topic: chatTopic.topic,
          time: currentConversation.time,
          extractedAt: new Date().toISOString(),
          conversations: [{
            id: 1,
            time: currentConversation.time,
            messages: currentConversation.messages
          }]
        };

        allTopics.push(topicData);
        logger.info(`  提取 ${currentConversation.messages.length} 条消息`);
      }
    }

    logger.info(`${agentName} 处理完成，共 ${allTopics.length} 个专题`);

    if (allTopics.length > 0) {
      return {
        success: true,
        data: {
          agent: agentName,
          agentId: agentId,
          extractedAt: new Date().toISOString(),
          topics: allTopics
        }
      };
    }

    return { success: true, data: null };
  }

  /**
   * 同步所有账户的智能体
   */
  async syncAllAgents() {
    if (this.isSyncing) {
      logger.warn('同步任务正在进行中，请稍后再试');
      return {
        success: false,
        error: '同步任务正在进行中'
      };
    }

    this.isSyncing = true;
    this.syncProgress = { total: 0, completed: 0, failed: 0, currentAgent: null };

    const syncLog = syncLogDAO.startSync('full_sync');
    logger.info('开始全量同步所有智能体数据', { syncLogId: syncLog.id });

    const results = [];
    let totalRecords = 0;
    let totalAgents = 0;
    let browser = null;

    try {
      logger.info('启动浏览器...');
      browser = await puppeteer.launch({
        headless: 'new',
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
          '--no-first-run',
          '--no-zygote',
          '--max-old-space-size=512',
          '--disable-extensions',
          '--disable-default-apps',
          '--disable-sync',
          '--disable-translate',
          '--metrics-recording-only',
          '--no-pings',
          '--process-per-site'
        ],
        timeout: 30000
      });
      logger.info('浏览器启动完成');

      const accounts = parseAccounts();
      const allAgents = [];
      const userContexts = [];

      for (const account of accounts) {
        logger.info(`获取用户 ${account.username} 的智能体列表...`);
        const userContext = await this.createUserContext(browser, account.username);
        if (!userContext) {
          logger.warn(`跳过用户 ${account.username}（会话不可用）`);
          continue;
        }
        userContexts.push(userContext);

        const userAgents = await this.getAgentsForUser(userContext);
        allAgents.push(...userAgents);
      }

      totalAgents = allAgents.length;
      this.syncProgress.total = allAgents.length;

      const dbAgents = allAgents.map(agent => ({
        agent_id: String(agent.id),
        username: agent.username || '',
        name: agent.name,
        description: agent.description || null,
        avatar_url: agent.avatar_url || null
      }));
      const savedAgents = agentDao.batchUpsert(dbAgents);
      logger.info(`已保存 ${savedAgents.length} 个智能体到数据库`);

      if (allAgents.length === 0) {
        console.log('没有找到任何账户的智能体');
      } else {
        console.log(`共获取到 ${allAgents.length} 个智能体，开始同步`);
      }

      logger.info(`共获取到 ${allAgents.length} 个智能体，开始同步`);

      for (const agent of allAgents) {
        const userContext = userContexts.find(ctx => ctx.username === agent.username);
        if (!userContext) {
          logger.error(`未找到用户 ${agent.username} 的浏览器上下文，跳过智能体 ${agent.name}`);
          this.syncProgress.failed++;
          continue;
        }

        this.syncProgress.currentAgent = `${agent.name} [${agent.username}]`;
        logger.info(`正在同步智能体: ${agent.name} (ID: ${agent.id}) [用户: ${agent.username}]`);

        try {
          const extractResult = await this.extractChatsWithUserContext(userContext, agent.name, agent.id);

          if (extractResult.success && extractResult.data) {
            const saveResult = await this.saveChatRecords(agent.id, extractResult.data.topics);
            const recordsCount = saveResult.totalRecords || 0;
            totalRecords += recordsCount;
            this.syncProgress.completed++;
            results.push({
              agent: agent.name,
              agentId: agent.id,
              username: agent.username,
              success: true,
              recordsCount
            });
            logger.info(`智能体 ${agent.name} [${agent.username}] 同步完成，共 ${recordsCount} 条记录`);
          } else if (extractResult.success && !extractResult.data) {
            this.syncProgress.completed++;
            results.push({
              agent: agent.name,
              agentId: agent.id,
              username: agent.username,
              success: true,
              recordsCount: 0
            });
          } else {
            this.syncProgress.failed++;
            results.push({
              agent: agent.name,
              agentId: agent.id,
              username: agent.username,
              success: false,
              error: extractResult.error || '未知错误'
            });
            logger.error(`智能体 ${agent.name} [${agent.username}] 同步失败`, { error: extractResult.error });
          }
        } catch (error) {
          this.syncProgress.failed++;
          results.push({
            agent: agent.name,
            agentId: agent.id,
            username: agent.username,
            success: false,
            error: error.message
          });
          logger.error(`智能体 ${agent.name} [${agent.username}] 同步异常`, { error: error.message });
        }
      }

      syncLogDAO.markCompleted(syncLog.id, {
        agents_count: totalAgents,
        records_count: totalRecords
      });

      this.lastSyncResult = {
        success: true,
        syncedAt: new Date().toISOString(),
        totalAgents: totalAgents,
        completedAgents: this.syncProgress.completed,
        failedAgents: this.syncProgress.failed,
        totalRecords,
        results
      };

      logger.info('全量同步完成', {
        totalAgents: totalAgents,
        completed: this.syncProgress.completed,
        failed: this.syncProgress.failed,
        totalRecords
      });

      return this.lastSyncResult;

    } catch (error) {
      syncLogDAO.markFailed(syncLog.id, error.message, {
        agents_count: this.syncProgress.completed + this.syncProgress.failed,
        records_count: totalRecords
      });

      this.lastSyncResult = {
        success: false,
        syncedAt: new Date().toISOString(),
        error: error.message,
        results
      };

      logger.error('全量同步失败', { error: error.message });
      return this.lastSyncResult;

    } finally {
      this.isSyncing = false;
      this.syncProgress.currentAgent = null;
      if (browser) {
        try {
          await browser.close();
          logger.info('浏览器已关闭');
        } catch (closeError) {
          logger.error('关闭浏览器失败', { error: closeError.message });
        }
      }
    }
  }

  async syncAgent(agentId, agentName = null) {
    if (this.isSyncing) {
      return {
        success: false,
        error: '同步任务正在进行中'
      };
    }

    this.isSyncing = true;

    const syncLog = syncLogDAO.startSync('single_agent_sync');
    logger.info(`开始同步单个智能体: ${agentId}`, { agentName });

    let browser = null;

    try {
      browser = await puppeteer.launch({
        headless: 'new',
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
          '--no-first-run',
          '--no-zygote',
          '--max-old-space-size=512'
        ],
        timeout: 30000
      });

      const accounts = parseAccounts();
      let foundAgent = null;
      let userContext = null;

      for (const account of accounts) {
        const ctx = await this.createUserContext(browser, account.username);
        if (!ctx) continue;

        const agents = await this.getAgentsForUser(ctx);
        const agent = agents.find(a => a.id === agentId || a.name === agentId);
        if (agent) {
          foundAgent = agent;
          userContext = ctx;
          break;
        }
        await ctx.context.close();
      }

      if (!foundAgent || !userContext) {
        throw new Error(`未找到智能体: ${agentId}`);
      }

      const agentDao = require('./database/agent-dao');
      agentDao.upsert({
        agent_id: String(foundAgent.id),
        username: foundAgent.username || '',
        name: foundAgent.name,
        description: foundAgent.description || null,
        avatar_url: foundAgent.avatar_url || null
      });

      const extractResult = await this.extractChatsWithUserContext(userContext, foundAgent.name, foundAgent.id);

      if (extractResult.success && extractResult.data) {
        const saveResult = await this.saveChatRecords(foundAgent.id, extractResult.data.topics);

        syncLogDAO.markCompleted(syncLog.id, {
          agents_count: 1,
          records_count: saveResult.totalRecords || 0
        });

        logger.info(`智能体 ${foundAgent.name} 同步完成`, { recordsCount: saveResult.totalRecords });

        return {
          success: true,
          agent: foundAgent.name,
          agentId: foundAgent.id,
          username: foundAgent.username,
          recordsCount: saveResult.totalRecords || 0,
          syncedAt: new Date().toISOString()
        };
      } else if (extractResult.success && !extractResult.data) {
        syncLogDAO.markCompleted(syncLog.id, {
          agents_count: 1,
          records_count: 0
        });

        logger.info(`智能体 ${foundAgent.name} 无聊天记录`);

        return {
          success: true,
          agent: foundAgent.name,
          agentId: foundAgent.id,
          username: foundAgent.username,
          recordsCount: 0,
          noRecords: true,
          syncedAt: new Date().toISOString()
        };
      } else {
        throw new Error(extractResult.error || '未获取到聊天记录');
      }

    } catch (error) {
      syncLogDAO.markFailed(syncLog.id, error.message);
      logger.error(`智能体 ${agentId} 同步失败`, { error: error.message });

      return {
        success: false,
        agentId,
        error: error.message,
        syncedAt: new Date().toISOString()
      };

    } finally {
      this.isSyncing = false;
      if (browser) {
        try {
          await browser.close();
          logger.info('浏览器已关闭');
        } catch (closeError) {
          logger.error('关闭浏览器失败', { error: closeError.message });
        }
      }
    }
  }

  async syncAgentWithService(agentName, agentId, chatsService, username = null) {
    try {
      const agentDao = require('./database/agent-dao');
      agentDao.upsert({
        agent_id: String(agentId),
        username: username || '',
        name: agentName,
        description: null,
        avatar_url: null
      });

      const result = await chatsService.extractChatsData(agentName, agentId);

      if (!result.success) {
        return {
          success: false,
          error: result.error || '获取聊天记录失败'
        };
      }

      if (!result.data || !result.data.topics || result.data.topics.length === 0) {
        logger.info(`智能体 ${agentName} 没有聊天记录`);
        return {
          success: true,
          recordsCount: 0
        };
      }

      const saveResult = await this.saveChatRecords(agentId, result.data.topics);

      return {
        success: true,
        recordsCount: saveResult.totalRecords
      };

    } catch (error) {
      return {
        success: false,
        error: error.message
      };
    }
  }

  async saveChatRecords(agentId, topics) {
    if (!topics || !Array.isArray(topics)) {
      return {
        success: false,
        error: '无效的聊天记录数据'
      };
    }

    const result = {
      topicsCount: 0,
      totalRecords: 0,
      newTopics: 0,
      newRecords: 0
    };

    logger.info(`开始保存智能体 ${agentId} 的聊天记录`, { topicsCount: topics.length });

    for (const topic of topics) {
      try {
        const topicId = `${agentId}_${topic.id}`;
        const existingTopic = TopicDAO.findByAgentAndTopicId(agentId, topicId);

        if (!existingTopic) {
          TopicDAO.create({
            agent_id: agentId,
            topic_id: topicId,
            title: topic.topic,
            created_at: topic.time || new Date().toISOString()
          });
          result.newTopics++;
        }

        result.topicsCount++;

        if (topic.conversations && Array.isArray(topic.conversations)) {
          for (const conversation of topic.conversations) {
            if (conversation.messages && Array.isArray(conversation.messages)) {
              const recordsToInsert = [];

              for (const message of conversation.messages) {
                const timestamp = conversation.time || new Date().toISOString();
                
                const existing = RecordDAO.findByTopicIdContent(topicId, message.role, message.content, timestamp);
                if (existing) {
                  result.totalRecords++;
                  continue;
                }

                recordsToInsert.push({
                  agent_id: agentId,
                  topic_id: topicId,
                  role: message.role || 'User',
                  content: message.content,
                  timestamp
                });
              }

              if (recordsToInsert.length > 0) {
                const insertedRecords = RecordDAO.batchCreate(recordsToInsert);
                result.newRecords += insertedRecords.length;
                result.totalRecords += insertedRecords.length;
              }
            }
          }
        }

      } catch (error) {
        logger.error(`保存话题 ${topic.topic} 失败`, { error: error.message });
      }
    }

    logger.info(`智能体 ${agentId} 聊天记录保存完成`, {
      topicsCount: result.topicsCount,
      totalRecords: result.totalRecords,
      newTopics: result.newTopics,
      newRecords: result.newRecords
    });

    return {
      success: true,
      ...result
    };
  }

  getSyncStatus() {
    const latestSync = syncLogDAO.getLatestByType('full_sync');
    const latestSuccessfulSync = syncLogDAO.getLatestSuccessful('full_sync');
    const runningSyncs = syncLogDAO.getRunningSyncs();
    const syncStats = syncLogDAO.getSyncStats({ days: 7 });

    return {
      isSyncing: this.isSyncing,
      currentProgress: this.isSyncing ? this.syncProgress : null,
      lastSyncResult: this.lastSyncResult,
      latestSync: latestSync ? {
        id: latestSync.id,
        status: latestSync.status,
        startedAt: latestSync.started_at,
        completedAt: latestSync.completed_at,
        agentsCount: latestSync.agents_count,
        recordsCount: latestSync.records_count,
        errorMessage: latestSync.error_message
      } : null,
      latestSuccessfulSync: latestSuccessfulSync ? {
        id: latestSuccessfulSync.id,
        startedAt: latestSuccessfulSync.started_at,
        completedAt: latestSuccessfulSync.completed_at,
        agentsCount: latestSuccessfulSync.agents_count,
        recordsCount: latestSuccessfulSync.records_count
      } : null,
      runningSyncs: runningSyncs.map(s => ({
        id: s.id,
        syncType: s.sync_type,
        startedAt: s.started_at
      })),
      weeklyStats: syncStats
    };
  }

  scheduleSync(intervalMinutes = 60) {
    const cronExpression = `*/${intervalMinutes} * * * *`;

    const taskConfig = {
      name: '聊天记录同步任务',
      description: `每 ${intervalMinutes} 分钟自动同步所有智能体的聊天记录`,
      cronExpression,
      handler: async () => {
        logger.info('定时同步任务触发');
        return await this.syncAllAgents();
      },
      enabled: true,
      timeout: 600000,
      maxRetries: 2,
      retryDelay: 30000,
      runImmediately: false
    };

    scheduler.registerTask(SYNC_TASK_ID, taskConfig);

    if (!scheduler.isRunning) {
      scheduler.start();
    }

    logger.info('同步任务已调度', { intervalMinutes, cronExpression });

    return {
      success: true,
      taskId: SYNC_TASK_ID,
      intervalMinutes,
      cronExpression,
      nextRunAt: scheduler.getNextRunTime(cronExpression)
    };
  }

  cancelScheduledSync() {
    scheduler.unregisterTask(SYNC_TASK_ID);
    logger.info('同步任务已取消');
    return { success: true, message: '同步任务已取消' };
  }

  getScheduledSyncStatus() {
    const task = scheduler.getTask(SYNC_TASK_ID);
    const status = scheduler.getTaskStatus(SYNC_TASK_ID);

    if (!task) {
      return {
        scheduled: false,
        message: '没有已调度的同步任务'
      };
    }

    return {
      scheduled: true,
      taskId: SYNC_TASK_ID,
      name: task.name,
      enabled: task.enabled,
      cronExpression: task.cronExpression,
      status: status?.status,
      nextRunAt: status?.nextRunAt,
      lastRunAt: status?.lastRunAt
    };
  }

  async runScheduledSyncNow() {
    return await scheduler.runTaskNow(SYNC_TASK_ID);
  }

  getSyncHistory(options = {}) {
    const limit = options.limit || 20;
    const offset = options.offset || 0;

    const logs = syncLogDAO.findAll({ limit, offset });

    return logs.map(log => ({
      id: log.id,
      syncType: log.sync_type,
      status: log.status,
      agentsCount: log.agents_count,
      recordsCount: log.records_count,
      startedAt: log.started_at,
      completedAt: log.completed_at,
      errorMessage: log.error_message
    }));
  }

  getSyncProgress() {
    return {
      isSyncing: this.isSyncing,
      ...this.syncProgress
    };
  }

  async incrementalSync(agentId) {
    const latestSync = syncLogDAO.getLatestSuccessful('single_agent_sync');

    logger.info(`开始增量同步智能体 ${agentId}`, {
      lastSync: latestSync?.completed_at || 'never'
    });

    return await this.syncAgent(agentId);
  }
}

const syncService = new SyncService();

module.exports = {
  SyncService,
  syncService
};
