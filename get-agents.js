const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');
const agentDao = require('./database/agent-dao');
const sessionDao = require('./database/session-dao');
const { parseAccounts } = require('./multi-account-login');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * 获取平台智能体列表（支持多账户）
 */
class AgentListService {
  constructor() {
    this.sessionDir = path.join(__dirname, 'session');
    this.agentsCachePath = path.join(__dirname, 'data', 'agents-cache.json');
  }

  /**
   * 获取所有活跃账户的会话路径
   */
  getActiveSessionPaths() {
    const sessions = [];
    
    const accounts = parseAccounts();
    for (const account of accounts) {
      const dbSession = sessionDao.getLatestSession(account.username);
      if (dbSession && dbSession.status === 'active') {
        sessions.push({ username: account.username, source: 'database', sessionData: dbSession });
        continue;
      }
      
      const userSessionPath = path.join(this.sessionDir, account.username, 'session.json');
      if (fs.existsSync(userSessionPath)) {
        sessions.push({ username: account.username, source: 'file', sessionPath: userSessionPath });
        continue;
      }
      
      console.log(`账户 ${account.username} 没有可用会话`);
    }
    
    if (sessions.length === 0) {
      const fallbackPath = path.join(this.sessionDir, 'session.json');
      if (fs.existsSync(fallbackPath)) {
        try {
          const data = JSON.parse(fs.readFileSync(fallbackPath, 'utf8'));
          const username = data.username || 'unknown';
          sessions.push({ username, source: 'file', sessionPath: fallbackPath });
        } catch (e) {
          // ignore
        }
      }
    }
    
    return sessions;
  }

  /**
   * 从单个账户的会话中获取智能体列表
   */
  async fetchAgentsFromSession(sessionInfo) {
    const { username, source } = sessionInfo;
    let sessionData = null;
    
    if (source === 'database') {
      const dbSession = sessionInfo.sessionData;
      sessionData = {
        cookies: dbSession.cookies ? JSON.parse(dbSession.cookies) : [],
        localStorage: dbSession.local_storage ? JSON.parse(dbSession.local_storage) : {},
        username: dbSession.username,
        savedAt: dbSession.saved_at
      };
    } else if (source === 'file') {
      sessionData = JSON.parse(fs.readFileSync(sessionInfo.sessionPath, 'utf8'));
    }
    
    if (!sessionData || !sessionData.cookies || sessionData.cookies.length === 0) {
      console.log(`账户 ${username} 会话无有效 cookies，跳过`);
      return [];
    }
    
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
      
      const page = await browser.newPage();
      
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
      
      await page.goto('https://xiaozhi.me/console/agents', {
        waitUntil: 'domcontentloaded',
        timeout: 30000
      });
      
      await sleep(5000);
      
      const currentUrl = page.url();
      if (currentUrl.includes('/login')) {
        console.log(`账户 ${username} 会话已过期，跳过`);
        return [];
      }
      
      const agents = await page.evaluate(() => {
        const results = [];
        const seenIds = new Set();
        
        const selectors = [
          '.ant-card',
          '.agent-card',
          '.agent-item',
          '[class*="agent"]',
          '[class*="card"]'
        ];
        
        let elements = [];
        for (const selector of selectors) {
          const found = document.querySelectorAll(selector);
          if (found.length > 0) {
            elements = Array.from(found);
            break;
          }
        }
        
        elements.forEach((el, index) => {
          const linkEl = el.querySelector('a[href*="/agents/"]');
          let id = null;
          
          if (linkEl) {
            const href = linkEl.getAttribute('href');
            const match = href.match(/\/agents\/(\d+)/);
            if (match) {
              id = match[1];
            }
          }
          
          if (!id || seenIds.has(id)) {
            return;
          }
          
          seenIds.add(id);
          
          const nameSelectors = [
            '.ant-card-meta-title',
            '.ant-card-head-title',
            '.ant-typography',
            'h3', 'h4', 'h5'
          ];
          
          let name = '';
          for (const selector of nameSelectors) {
            const nameEl = el.querySelector(selector);
            if (nameEl) {
              const text = nameEl.textContent.trim();
              if (text && text.length > 0 && text.length < 30 && 
                  !text.includes('角色') && !text.includes('音色') && !text.includes('语言模型')) {
                name = text;
                break;
              }
            }
          }
          
          if (!name) {
            name = `智能体${index + 1}`;
          }
          
          const descEl = el.querySelector('[class*="desc"], [class*="description"], .ant-card-meta-description');
          const description = descEl?.textContent?.trim() || '';
          
          if (name && name.length < 100) {
            results.push({
              id,
              name,
              description,
              index: results.length
            });
          }
        });
        
        return results;
      });
      
      await browser.close();
      
      return agents.map(agent => ({
        ...agent,
        username
      }));
      
    } catch (error) {
      console.error(`账户 ${username} 获取智能体列表失败:`, error.message);
      
      if (browser) {
        await browser.close().catch(() => {});
      }
      
      return [];
    }
  }

  /**
   * 获取智能体列表（支持多账户）
   * 优先级：数据库 -> 缓存 -> 网络获取所有账户
   */
  async getAgents(options = {}) {
    const { refresh = false } = options;
    
    if (!refresh) {
      const dbAgents = this.getAgentsFromDB();
      if (dbAgents && dbAgents.length > 0) {
        console.log('从数据库加载智能体列表:', dbAgents.length, '个');
        return dbAgents;
      }

      const cachedAgents = this.loadCachedAgents();
      if (cachedAgents && cachedAgents.length > 0) {
        console.log('从缓存加载智能体列表:', cachedAgents.length, '个');
        this.saveAgentsToDB(cachedAgents);
        return cachedAgents;
      }
    }
    
    const activeSessions = this.getActiveSessionPaths();
    if (activeSessions.length > 0) {
      console.log(`从 ${activeSessions.length} 个账户获取智能体列表...`);
      
      const allAgents = [];
      for (const sessionInfo of activeSessions) {
        try {
          const agents = await this.fetchAgentsFromSession(sessionInfo);
          console.log(`账户 ${sessionInfo.username}: 找到 ${agents.length} 个智能体`);
          allAgents.push(...agents);
        } catch (err) {
          console.error(`账户 ${sessionInfo.username} 获取失败:`, err.message);
        }
      }
      
      if (allAgents.length > 0) {
        console.log(`共找到 ${allAgents.length} 个智能体`);
        allAgents.forEach((agent, i) => {
          console.log(`  [${i}] ${agent.name} (ID: ${agent.id}) [${agent.username}]`);
        });
        
        this.saveAgentsCache(allAgents);
        this.saveAgentsToDB(allAgents);
        return allAgents;
      }
    }
    
    const localAgents = this.getAgentsFromLocalFiles();
    if (localAgents && localAgents.length > 0) {
      console.log('从本地文件加载智能体列表（网络获取失败时的降级方案）:', localAgents.length, '个');
      this.saveAgentsCache(localAgents);
      return localAgents;
    }
    
    if (activeSessions.length === 0) {
      throw new Error('没有可用的账户会话');
    }
    
    return [];
  }

  /**
   * 从本地数据文件推断智能体列表
   */
  getAgentsFromLocalFiles() {
    const dataPath = path.join(__dirname, 'data');
    if (!fs.existsSync(dataPath)) {
      return [];
    }
    
    const files = fs.readdirSync(dataPath);
    const agentSet = new Set();
    
    files.forEach(file => {
      if (file.endsWith('_latest.json')) {
        const match = file.match(/^(.+)_latest\.json$/);
        if (match) {
          const agentName = match[1].replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, '_');
          agentSet.add(agentName);
        }
      }
    });
    
    const agents = Array.from(agentSet).map((name) => {
      const dbAgent = agentDao.findByName(name);
      const realAgent = dbAgent && dbAgent.length > 0 ? dbAgent[0] : null;
      return {
        id: realAgent ? realAgent.agent_id : `local_${name}`,
        name: name,
        description: realAgent ? (realAgent.description || `智能体 ${name}`) : `智能体 ${name}`,
        username: realAgent ? (realAgent.username || '') : '',
        index: realAgent ? realAgent.id : 0
      };
    });
    
    console.log('从本地文件推断出智能体:', agents.map(a => `${a.name}(ID:${a.id})`).join(', '));
    return agents;
  }

  /**
   * 加载缓存的智能体列表
   */
  loadCachedAgents() {
    if (fs.existsSync(this.agentsCachePath)) {
      try {
        const cache = JSON.parse(fs.readFileSync(this.agentsCachePath, 'utf8'));
        const cacheAge = Date.now() - new Date(cache.savedAt).getTime();
        
        if (cacheAge < 24 * 60 * 60 * 1000) {
          return cache.agents;
        }
      } catch (error) {
        console.error('读取缓存失败:', error.message);
      }
    }
    return null;
  }

  /**
   * 保存智能体列表到缓存
   */
  saveAgentsCache(agents) {
    try {
      const cache = {
        agents,
        savedAt: new Date().toISOString()
      };
      
      const cacheDir = path.dirname(this.agentsCachePath);
      if (!fs.existsSync(cacheDir)) {
        fs.mkdirSync(cacheDir, { recursive: true });
      }
      
      fs.writeFileSync(this.agentsCachePath, JSON.stringify(cache, null, 2));
      console.log('智能体列表已缓存到:', this.agentsCachePath);
    } catch (error) {
      console.error('保存缓存失败:', error.message);
    }
  }

  /**
   * 验证智能体密码
   */
  validateAgentPassword(agentName, password) {
    const expectedPassword = agentName + '123';
    return password === expectedPassword;
  }

  /**
   * 从数据库获取智能体列表
   */
  getAgentsFromDB() {
    try {
      const agents = agentDao.findAll();
      if (agents && agents.length > 0) {
        console.log('从数据库加载智能体列表:', agents.length, '个');
        return agents.map(agent => ({
          id: agent.agent_id,
          name: agent.name,
          description: agent.description || '',
          avatar_url: agent.avatar_url,
          index: agent.id,
          username: agent.username || ''
        }));
      }
      return [];
    } catch (error) {
      console.error('从数据库读取智能体列表失败:', error.message);
      return null;
    }
  }

  /**
   * 保存智能体列表到数据库
   */
  saveAgentsToDB(agents) {
    try {
      const dbAgents = agents.map(agent => ({
        agent_id: String(agent.id),
        username: agent.username || '',
        name: agent.name,
        description: agent.description || null,
        avatar_url: agent.avatar_url || null
      }));
      
      const results = agentDao.batchUpsert(dbAgents);
      console.log('智能体列表已保存到数据库:', results.length, '个');
      return results;
    } catch (error) {
      console.error('保存智能体列表到数据库失败:', error.message);
      return null;
    }
  }

  /**
   * 更新智能体信息
   */
  updateAgentInfo(agentId, data) {
    try {
      const result = agentDao.updateByAgentId(String(agentId), {
        name: data.name,
        description: data.description,
        avatar_url: data.avatar_url
      });
      
      if (result.changes > 0) {
        console.log('智能体信息已更新:', agentId);
        return true;
      }
      return false;
    } catch (error) {
      console.error('更新智能体信息失败:', error.message);
      return false;
    }
  }

  /**
   * 获取单个智能体信息（优先数据库）
   */
  getAgentById(agentId) {
    try {
      const agent = agentDao.findByAgentId(String(agentId));
      if (agent) {
        return {
          id: agent.agent_id,
          name: agent.name,
          description: agent.description || '',
          avatar_url: agent.avatar_url,
          index: agent.id,
          username: agent.username || ''
        };
      }
      return null;
    } catch (error) {
      console.error('获取智能体信息失败:', error.message);
      return null;
    }
  }
}

// 导出单例
const agentListService = new AgentListService();

module.exports = {
  AgentListService,
  agentListService
};
