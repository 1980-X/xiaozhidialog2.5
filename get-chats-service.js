const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * 聊天记录获取服务类
 * 负责从平台获取所有智能体的聊天记录（最近 3 天），不保存到本地
 */
class GetChatsService {
  constructor(username = null) {
    if (username) {
      this.sessionPath = path.join(__dirname, 'session', username, 'session.json');
    } else {
      this.sessionPath = path.join(__dirname, 'session', 'session.json');
      const sessionDir = path.join(__dirname, 'session');
      if (fs.existsSync(sessionDir)) {
        const dirs = fs.readdirSync(sessionDir, { withFileTypes: true })
          .filter(d => d.isDirectory())
          .map(d => d.name);
        for (const dir of dirs) {
          const candidate = path.join(sessionDir, dir, 'session.json');
          if (fs.existsSync(candidate)) {
            this.sessionPath = candidate;
            break;
          }
        }
      }
    }
    this.dataPath = path.join(__dirname, 'data');
    this.browser = null;
    this.page = null;
    
    this.agents = null;
    
    this.timeRegex = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}$/;
  }

  /**
   * 初始化浏览器和页面
   */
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

  /**
   * 恢复会话状态
   */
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

  /**
   * 动态获取智能体列表
   */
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
              // 标题通常较短（不超过 30 字符），且不包含"角色"、"音色"、"语言模型"等关键词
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
              // 智能体名称通常是不包含"角色"、"音色"、"语言模型"等关键词的第一行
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

  /**
   * 获取智能体列表（兼容旧方法）
   */
  getAgentList() {
    if (!this.agents) {
      console.log('智能体列表未初始化，请先调用 fetchAgentList()');
      return [];
    }
    return this.agents;
  }

  /**
   * 根据智能体名称获取智能体 ID
   */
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

  /**
   * 获取单个智能体的聊天记录
   */
  async getAgentChats(agentName, agentId) {
    console.log(`\n========== 处理 ${agentName} (ID: ${agentId}) ==========`);
    
    try {
      const agentUrl = `https://xiaozhi.me/console/agents/${agentId}/chats`;
      console.log(`访问页面：${agentUrl}`);
      
      await this.page.goto(agentUrl, {
        waitUntil: 'domcontentloaded',
        timeout: 30000
      });
      
      await sleep(8000);
      
      const pageLines = await this.page.evaluate(() => {
        const bodyText = document.body.innerText;
        return bodyText.split('\n').map(line => line.trim()).filter(line => line.length > 0);
      });
      
      console.log(`页面文本行数：${pageLines.length}`);
      
      const chatTopicsFromList = await this.page.evaluate(() => {
        const listItems = document.querySelectorAll('.ant-list-item');
        console.log(`找到 ${listItems.length} 个 ant-list-item 元素`);
        const topics = [];
        listItems.forEach((item, index) => {
          const text = item.textContent.trim();
          console.log(`  [${index}] ${text.substring(0, 50)}`);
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
        const emptyData = {
          agent: agentName,
          extractedAt: new Date().toISOString(),
          topics: [],
          message: '该智能体没有聊天记录'
        };
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const emptyPath = path.join(this.dataPath, `${agentName}_${timestamp}.json`);
        fs.writeFileSync(emptyPath, JSON.stringify(emptyData, null, 2));
        console.log(`已保存空记录文件：${emptyPath}`);
        return { success: true, data: emptyData };
      }
      
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const allTopics = [];
      
      for (const chatTopic of chatTopicsFromList) {
        console.log(`\n  处理专题：${chatTopic.topic}`);
        
        const topicIndex = pageLines.findIndex(line => line === chatTopic.topic);
        
        if (topicIndex === -1) {
          console.log(`  未在页面文本中找到主题，跳过`);
          continue;
        }
        
        const chatLines = pageLines.slice(topicIndex);
        
        const conversations = [];
        let currentConversation = {
          time: '',
          messages: []
        };
        let pendingRole = null;
        let firstTimeFound = false;
        
        for (let i = 1; i < chatLines.length; i++) {
          const line = chatLines[i];
          
          if (line.includes('音频数据') ||
              line.includes('© 2025') ||
              line.includes('粤 ICP') ||
              line.includes('chenlan@') ||
              line.includes('扫码商务') ||
              line.includes('网信算备')) {
            continue;
          }
          
          if (chatTopicsFromList.some(ct => ct.topic === line && ct.index !== chatTopic.index)) {
            continue;
          }
          
          if (line.startsWith('self.') || 
              line.startsWith('{') || 
              line.match(/^\d+ms$/)) {
            continue;
          }
          
          if (this.timeRegex.test(line)) {
            if (!firstTimeFound) {
              currentConversation.time = line;
              firstTimeFound = true;
              console.log(`    对话时间：${line}`);
            }
            continue;
          }
          
          if (line === 'User' || line === 'AI' || line === 'Tool') {
            pendingRole = line;
            console.log(`    角色标记：${line}`);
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
            console.log(`    消息 [${role}]: ${line.substring(0, 30)}`);
            pendingRole = null;
          }
        }
        
        if (currentConversation.messages.length > 0) {
          conversations.push(currentConversation);
        }
        
        console.log(`  提取到 ${conversations.length} 条对话，共 ${conversations[0]?.messages?.length || 0} 条消息`);
        
        const topicData = {
          id: chatTopic.index + 1,
          topic: chatTopic.topic,
          time: conversations.length > 0 ? conversations[0].time : '',
          extractedAt: new Date().toISOString(),
          conversations: conversations.map((c, idx) => ({
            id: idx + 1,
            time: c.time,
            messages: c.messages
          }))
        };
        
        allTopics.push(topicData);
      }
      
      console.log(`\n${agentName} 处理完成，共 ${allTopics.length} 个专题`);
      
      if (allTopics.length > 0) {
        const safeAgentName = agentName.replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, '_');
        const filePath = path.join(this.dataPath, `${safeAgentName}_${timestamp}.json`);
        
        const chatData = {
          agent: agentName,
          extractedAt: new Date().toISOString(),
          topics: allTopics
        };
        
        // 只保存 latest 文件，不保存带时间戳的文件
        const latestPath = path.join(this.dataPath, `${safeAgentName}_latest.json`);
        fs.writeFileSync(latestPath, JSON.stringify(chatData, null, 2));
        console.log(`已更新 latest 文件：${latestPath}`);
        
        return { success: true, data: chatData };
      }
      
      return { success: true, data: null };
      
    } catch (error) {
      console.error(`${agentName} 处理失败：`, error.message);
      return { success: false, error: error.message };
    }
  }
  
  /**
   * 获取聊天记录（不保存文件，返回内存数据）
   */
  async getAgentChatsInMemory(agentName) {
    try {
      console.log(`[内存模式] 获取 ${agentName} 的聊天记录...`);
      
      await this.initBrowser();
      const sessionRestored = await this.restoreSession();
      
      if (!sessionRestored) {
        console.error('[内存模式] 会话恢复失败');
        await this.close();
        return null;
      }
      
      // 动态获取智能体列表
      await this.fetchAgentList();
      
      // 根据 agentName 查找对应的 agentId
      const agentId = this.getAgentIdByName(agentName);
      
      if (!agentId) {
        console.error(`[内存模式] 未找到智能体：${agentName}`);
        await this.close();
        return null;
      }
      
      console.log(`[内存模式] 找到智能体：${agentName} (ID: ${agentId})`);
      
      // 直接获取该智能体的聊天记录
      const result = await this.extractChatsData(agentName, agentId);
      
      await this.close();
      
      if (result.success && result.data) {
        console.log(`[内存模式] 获取成功，话题数：${result.data.topics.length}`);
        return result.data.topics;
      }
      
      return null;
    } catch (error) {
      console.error('[内存模式] 获取失败:', error.message);
      await this.close().catch(() => {});
      return null;
    }
  }
  
  /**
   * 提取聊天记录数据（内部方法）
   */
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

  /**
   * 获取所有智能体的聊天记录
   */
  async getAllChats() {
    try {
      console.log('=== 获取所有智能体的聊天记录 ===\n');
      
      if (!fs.existsSync(this.dataPath)) {
        fs.mkdirSync(this.dataPath, { recursive: true });
      }
      
      await this.initBrowser();
      await this.restoreSession();
      
      const agents = this.getAgentList();
      const results = [];
      
      for (const agent of agents) {
        const result = await this.getAgentChats(agent.name, agent.id);
        results.push({
          agent: agent.name,
          success: result.success,
          error: result.error || null
        });
      }
      
      await this.browser.close();
      
      console.log('\n=== 处理完成 ===');
      results.forEach(r => {
        console.log(`${r.agent}: ${r.success ? '成功' : '失败 - ' + r.error}`);
      });
      
      return {
        success: true,
        results
      };
      
    } catch (error) {
      console.error('获取聊天记录失败：', error.message);
      if (this.browser) {
        await this.browser.close();
      }
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * 检查小智平台是否有新的聊天记录
   * @param {string} agentName - 智能体名称
   * @param {string} agentId - 智能体ID
   * @param {string} lastLocalMessageTime - 本地数据库中最后一条消息的时间
   * @returns {Promise<{hasNew: boolean, lastPlatformTime?: string, topicsCount?: number}>}
   */
  async checkPlatformForNewChats(agentName, agentId, lastLocalMessageTime) {
    try {
      console.log(`[检查新记录] 检查 ${agentName} (ID: ${agentId}) 是否有新聊天记录...`);
      console.log(`[检查新记录] 本地最后消息时间: ${lastLocalMessageTime || '无'}`);
      
      const agentUrl = `https://xiaozhi.me/console/agents/${agentId}/chats`;
      
      let page;
      if (this.browser) {
        page = await this.browser.newPage();
      } else {
        await this.initBrowser();
        const sessionRestored = await this.restoreSession();
        if (!sessionRestored) {
          console.log('[检查新记录] 会话恢复失败');
          return { hasNew: false, error: '会话恢复失败' };
        }
        page = this.page;
      }
      
      await page.goto(agentUrl, {
        waitUntil: 'domcontentloaded',
        timeout: 30000
      });
      
      await sleep(5000);
      
      const chatTopicsFromList = await page.evaluate(() => {
        const listItems = document.querySelectorAll('.ant-list-item');
        const topics = [];
        listItems.forEach((item, index) => {
          const text = item.textContent.trim();
          if (text && text.length > 0 && text.length < 100) {
            topics.push({
              index: index,
              topic: text
            });
          }
        });
        return topics;
      });
      
      console.log(`[检查新记录] 平台上有 ${chatTopicsFromList.length} 个聊天主题`);
      
      if (chatTopicsFromList.length === 0) {
        if (page !== this.page) {
          await page.close();
        }
        return { hasNew: false, topicsCount: 0 };
      }
      
      const pageFullText = await page.evaluate(() => document.body.innerText);
      const pageLines = pageFullText.split('\n').map(l => l.trim()).filter(l => l);
      
      const timeRegex = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}$/;
      const platformTimes = [];
      
      for (const line of pageLines) {
        if (timeRegex.test(line)) {
          platformTimes.push(line);
        }
      }
      
      if (platformTimes.length === 0) {
        if (page !== this.page) {
          await page.close();
        }
        return { hasNew: false, topicsCount: chatTopicsFromList.length };
      }
      
      const lastPlatformTime = platformTimes.sort().reverse()[0];
      console.log(`[检查新记录] 平台最后消息时间: ${lastPlatformTime}`);
      
      if (!lastLocalMessageTime) {
        console.log('[检查新记录] 本地没有记录，平台有新记录');
        if (page !== this.page) {
          await page.close();
        }
        return { hasNew: true, lastPlatformTime, topicsCount: chatTopicsFromList.length };
      }
      
      const localTime = new Date(lastLocalMessageTime);
      const platformTime = new Date(lastPlatformTime);
      
      const hasNew = platformTime > localTime;
      console.log(`[检查新记录] 比较结果: ${hasNew ? '有新记录' : '无新记录'}`);
      
      if (page !== this.page) {
        await page.close();
      }
      
      return { hasNew, lastPlatformTime, topicsCount: chatTopicsFromList.length };
      
    } catch (error) {
      console.error(`[检查新记录] 检查失败:`, error.message);
      return { hasNew: false, error: error.message };
    }
  }

  /**
   * 关闭浏览器
   */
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

module.exports = {
  GetChatsService
};
