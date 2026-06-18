const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');
const { TopicDAO, RecordDAO } = require('./database/chat-dao');
const agentDAO = require('./database/agent-dao');
const { getDatabase } = require('./database/init');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

class GetChatsService {
  constructor() {
    this.sessionPath = path.join(__dirname, 'session', 'session.json');
    this.dataPath = path.join(__dirname, 'data');
    this.browser = null;
    this.page = null;
    this.agents = null;
    this.timeRegex = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}$/;
    this.progress = {
      total: 0,
      current: 0,
      agentName: '',
      status: 'idle'
    };
  }

  getProgress() {
    return { ...this.progress };
  }

  async initBrowser() {
    if (this.browser) {
      console.log('浏览器实例已存在，复用现有实例');
      return;
    }

    console.log('启动浏览器...');
    this.browser = await puppeteer.launch({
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
        '--process-per-site',
        '--disable-background-timer-throttling',
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding'
      ],
      ignoreDefaultArgs: ['--enable-automation'],
      timeout: 30000
    });
    this.page = await this.browser.newPage();
    console.log('浏览器启动完成');
  }

  async restoreSession() {
    try {
      if (!fs.existsSync(this.sessionPath)) {
        throw new Error('会话文件不存在，请先登录');
      }

      const sessionData = JSON.parse(fs.readFileSync(this.sessionPath, 'utf8'));
      console.log(`使用 ${new Date(sessionData.savedAt).toLocaleString()} 保存的会话`);

      await this.page.setCookie(...sessionData.cookies);

      await this.page.goto('https://xiaozhi.me/console/agents', {
        waitUntil: 'domcontentloaded',
        timeout: 30000
      });

      if (sessionData.localStorage) {
        await this.page.evaluate((localStorageData) => {
          for (const [key, value] of Object.entries(localStorageData)) {
            try {
              localStorage.setItem(key, value);
            } catch (e) {
              console.log('localStorage 设置失败:', key, e.message);
            }
          }
        }, sessionData.localStorage);
        console.log('localStorage 恢复完成');
      }

      await this.page.reload({
        waitUntil: 'domcontentloaded',
        timeout: 30000
      });

      await sleep(5000);
      console.log('会话恢复完成');

      return true;
    } catch (error) {
      console.error('恢复会话错误:', error.message);
      return false;
    }
  }

  async fetchAgentList() {
    if (this.agents) {
      return this.agents;
    }

    try {
      console.log('正在获取智能体列表...');

      const agents = await this.page.evaluate(() => {
        const allCards = document.querySelectorAll('.ant-card');
        const agentsList = [];

        for (const card of allCards) {
          const href = card.querySelector('a')?.href || '';
          const agentIdMatch = href.match(/\/agents\/(\d+)/);
          const agentId = agentIdMatch ? agentIdMatch[1] : null;

          if (!agentId) continue;

          let agentName = '';

          // 策略 1：查找卡片标题元素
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

          // 策略 2：从包含智能体 ID 的链接文本中提取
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

          // 策略 3：从卡片文本中提取第一个短文本行（不包含描述性信息）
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

      console.log(`找到 ${agents.length} 个智能体:`);
      agents.forEach((agent, i) => {
        console.log(`  [${i}] ${agent.name} (ID: ${agent.id})`);
      });

      this.agents = agents;
      return agents;
    } catch (error) {
      console.error('获取智能体列表失败:', error.message);
      return [];
    }
  }

  getAgentList() {
    if (!this.agents) {
      console.log('智能体列表未初始化，请先调用 fetchAgentList()');
      return [];
    }
    return this.agents;
  }

  getAgentIdByName(agentName) {
    if (!this.agents) {
      console.error('智能体列表未初始化');
      return null;
    }

    const agent = this.agents.find(a => a.name === agentName);
    if (agent) {
      console.log(`找到智能体：${agentName} (ID: ${agent.id})`);
      return agent.id;
    }

    console.error(`未找到智能体：${agentName}`);
    return null;
  }

  async extractChatsData(agentName, agentId) {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');

    try {
      // 复用主页面，而不是每次都创建新页面
      if (!this.page) {
        this.page = await this.browser.newPage();
      }
      const page = this.page;

      const agentUrl = `https://xiaozhi.me/console/agents/${agentId}/chats`;
      console.log(`访问页面：${agentUrl}`);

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

      console.log(`从列表中获取到 ${chatTopicsFromList.length} 个聊天主题`);

      if (chatTopicsFromList.length === 0) {
        console.log(`${agentName} 没有聊天记录`);
        return { success: true, data: null };
      }

      const allTopics = [];

      for (let t = 0; t < chatTopicsFromList.length; t++) {
        const chatTopic = chatTopicsFromList[t];
        console.log(`\n处理专题：${chatTopic.topic}`);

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
          console.log(`  未在页面中找到主题，跳过`);
          continue;
        }

        const chatLines = pageLines.slice(topicIndex);
        const currentConversation = {
          time: '',
          messages: []
        };

        let pendingRole = null;
        let firstTimeFound = false;

        for (let i = 1; i < chatLines.length; i++) {
          const line = chatLines[i];

          if (line.includes('音频数据') || line.includes('© 2025') ||
              line.includes('粤 ICP') || line.includes('chenlan@') ||
              line.includes('扫码商务') || line.includes('网信算备')) {
            continue;
          }

          if (this.timeRegex.test(line)) {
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
          console.log(`  提取 ${currentConversation.messages.length} 条消息`);
        }
      }

      console.log(`\n${agentName} 处理完成，共 ${allTopics.length} 个专题`);

      if (allTopics.length > 0) {
        const chatData = {
          agent: agentName,
          agentId: agentId,
          extractedAt: new Date().toISOString(),
          topics: allTopics
        };

        return { success: true, data: chatData };
      }

      return { success: true, data: null };

    } catch (error) {
      console.error(`${agentName} 处理失败：`, error.message);
      return { success: false, error: error.message };
    }
  }

  saveChatsToDatabase(agentId, chatData) {
    const db = getDatabase();
    const results = {
      topics: 0,
      messages: 0,
      errors: []
    };

    const saveTransaction = db.transaction(() => {
      for (const topic of chatData.topics) {
        try {
          const topicId = `${agentId}_${topic.id}_${Date.now()}`;

          TopicDAO.create({
            agent_id: agentId,
            topic_id: topicId,
            title: topic.topic,
            created_at: topic.time || new Date().toISOString()
          });
          results.topics++;

          for (const conversation of topic.conversations) {
            for (const msg of conversation.messages) {
              try {
                RecordDAO.create({
                  agent_id: agentId,
                  topic_id: topicId,
                  role: msg.role,
                  content: msg.content,
                  timestamp: conversation.time || new Date().toISOString()
                });
                results.messages++;
              } catch (msgError) {
                results.errors.push(`消息保存失败: ${msgError.message}`);
              }
            }
          }
        } catch (topicError) {
          results.errors.push(`主题保存失败: ${topicError.message}`);
        }
      }
    });

    saveTransaction();

    console.log(`[数据库] 保存完成: ${results.topics} 个主题, ${results.messages} 条消息`);
    if (results.errors.length > 0) {
      console.log(`[数据库] 错误: ${results.errors.length} 个`);
    }

    return results;
  }

  async fetchAllAgents() {
    const startTime = Date.now();
    const results = {
      success: true,
      agents: [],
      totalTopics: 0,
      totalMessages: 0,
      errors: [],
      duration: 0
    };

    try {
      console.log('\n=== 批量获取所有智能体聊天记录 ===\n');

      if (!fs.existsSync(this.dataPath)) {
        fs.mkdirSync(this.dataPath, { recursive: true });
      }

      await this.initBrowser();
      const sessionRestored = await this.restoreSession();

      if (!sessionRestored) {
        throw new Error('会话恢复失败');
      }

      const agents = await this.fetchAgentList();

      if (agents.length === 0) {
        throw new Error('未找到任何智能体');
      }

      console.log('\n[数据库] 保存智能体列表到数据库...');
      const agentDao = require('./database/agent-dao');
      for (const agent of agents) {
        try {
          agentDao.upsert({
            agent_id: agent.id,
            name: agent.name,
            description: agent.description || '',
            avatar_url: agent.avatar_url || null
          });
        } catch (saveError) {
          console.error(`[数据库] 保存智能体 ${agent.name} 失败:`, saveError.message);
        }
      }
      console.log(`[数据库] 已保存 ${agents.length} 个智能体信息\n`);

      this.progress.total = agents.length;
      this.progress.status = 'running';

      for (let i = 0; i < agents.length; i++) {
        const agent = agents[i];
        this.progress.current = i + 1;
        this.progress.agentName = agent.name;

        console.log(`\n========== [${i + 1}/${agents.length}] 处理 ${agent.name} (ID: ${agent.id}) ==========`);

        const agentResult = {
          name: agent.name,
          id: agent.id,
          success: false,
          topics: 0,
          messages: 0,
          error: null
        };

        try {
          const extractResult = await this.extractChatsData(agent.name, agent.id);

          if (extractResult.success && extractResult.data) {
            const saveResult = this.saveChatsToDatabase(agent.id, extractResult.data);

            agentResult.success = true;
            agentResult.topics = saveResult.topics;
            agentResult.messages = saveResult.messages;

            results.totalTopics += saveResult.topics;
            results.totalMessages += saveResult.messages;

            if (saveResult.errors.length > 0) {
              results.errors.push(...saveResult.errors.map(e => `[${agent.name}] ${e}`));
            }

            console.log(`[进度] ${agent.name} 完成: ${saveResult.topics} 主题, ${saveResult.messages} 消息`);
          } else if (extractResult.success && !extractResult.data) {
            agentResult.success = true;
            console.log(`[进度] ${agent.name} 没有聊天记录`);
          } else {
            agentResult.error = extractResult.error;
            results.errors.push(`[${agent.name}] ${extractResult.error}`);
          }
        } catch (error) {
          agentResult.error = error.message;
          results.errors.push(`[${agent.name}] ${error.message}`);
          console.error(`[错误] ${agent.name} 处理失败:`, error.message);
        }

        results.agents.push(agentResult);
      }

      this.progress.status = 'completed';

    } catch (error) {
      this.progress.status = 'failed';
      results.success = false;
      results.errors.push(error.message);
      console.error('批量获取失败:', error.message);
    } finally {
      if (this.browser) {
        await this.browser.close();
        console.log('\n浏览器已关闭');
      }
    }

    results.duration = Date.now() - startTime;

    console.log('\n========== 批量获取完成 ==========');
    console.log(`总耗时: ${(results.duration / 1000).toFixed(2)} 秒`);
    console.log(`智能体数: ${results.agents.length}`);
    console.log(`总主题数: ${results.totalTopics}`);
    console.log(`总消息数: ${results.totalMessages}`);

    if (results.errors.length > 0) {
      console.log(`\n错误列表 (${results.errors.length} 个):`);
      results.errors.forEach((err, i) => console.log(`  ${i + 1}. ${err}`));
    }

    return results;
  }

  async getAgentChats(agentName, options = {}) {
    const { saveToDatabase = false, saveToFile = true } = options;

    console.log(`\n=== 获取单个智能体聊天记录: ${agentName} ===\n`);

    try {
      await this.initBrowser();
      const sessionRestored = await this.restoreSession();

      if (!sessionRestored) {
        throw new Error('会话恢复失败');
      }

      await this.fetchAgentList();
      const agentId = this.getAgentIdByName(agentName);

      if (!agentId) {
        throw new Error(`未找到智能体: ${agentName}`);
      }

      const result = await this.extractChatsData(agentName, agentId);

      if (result.success && result.data) {
        if (saveToDatabase) {
          this.saveChatsToDatabase(agentId, result.data);
        }

        if (saveToFile) {
          const safeAgentName = agentName.replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, '_');
          const latestPath = path.join(this.dataPath, `${safeAgentName}_latest.json`);
          fs.writeFileSync(latestPath, JSON.stringify(result.data, null, 2));
          console.log(`已保存文件: ${latestPath}`);
        }
      }

      await this.close();

      return result;

    } catch (error) {
      console.error(`获取 ${agentName} 聊天记录失败:`, error.message);
      await this.close();
      return { success: false, error: error.message };
    }
  }

  async close() {
    if (this.browser) {
      try {
        await this.browser.close();
        console.log('浏览器已关闭');
      } catch (error) {
        console.error('关闭浏览器时出错:', error.message);
      } finally {
        this.browser = null;
        this.page = null;
        this.agents = null;
      }
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  const service = new GetChatsService();

  if (args.length === 0) {
    const result = await service.fetchAllAgents();
    console.log('\n结果:', JSON.stringify(result, null, 2));
  } else if (args[0] === '--single' && args[1]) {
    const result = await service.getAgentChats(args[1], {
      saveToDatabase: true,
      saveToFile: true
    });
    console.log('\n结果:', JSON.stringify(result, null, 2));
  } else {
    console.log('用法:');
    console.log('  node get-chats.js              # 批量获取所有智能体聊天记录');
    console.log('  node get-chats.js --single <agentName>  # 获取单个智能体聊天记录');
    process.exit(1);
  }
}

if (require.main === module) {
  main().catch(console.error);
}

module.exports = {
  GetChatsService
};
