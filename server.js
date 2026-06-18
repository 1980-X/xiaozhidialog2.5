const express = require('express');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const axios = require('axios');
require('dotenv').config();

const EMPTY_ANALYSIS = {
  topicList: [],
  riskLevel: '低风险',
  riskLevelEmoji: '🔵',
  warningType: '无',
  occurTime: '-',
  riskStatement: '-',
  suggestion: '未查询到该用户近3天的对话记录，请确认用户名正确或稍后重试'
};

function getLatestHistoryOrEmpty(agentId) {
  const analysisDAO = require('./database/analysis-dao');
  const latestAnalysis = analysisDAO.getLatestByAgent(agentId, 'psychology');
  
  if (latestAnalysis) {
    try {
      const analysis = typeof latestAnalysis.result === 'string'
        ? JSON.parse(latestAnalysis.result)
        : latestAnalysis.result;
      
      if (analysis && (analysis.riskLevel || analysis.topicList)) {
        const reportTime = latestAnalysis.analyzed_at
          ? new Date(latestAnalysis.analyzed_at).toLocaleString('zh-CN')
          : '未知';
        
        return {
          analysis,
          hasHistory: true,
          reportTime,
          dataSource: 'history',
          fromCache: true
        };
      }
    } catch (e) {
      logger.warn('解析历史分析报告失败', { agentId, error: e.message });
    }
  }
  
  return {
    analysis: EMPTY_ANALYSIS,
    hasHistory: false,
    dataSource: 'none',
    fromCache: false
  };
}

function killPortProcess(port) {
  return new Promise((resolve) => {
    const cmd = process.platform === 'win32'
      ? `for /f "tokens=5" %a in ('netstat -ano ^| findstr :${port} ^| findstr LISTENING') do taskkill /PID %a /F 2>nul`
      : `lsof -ti:${port} | xargs kill -9 2>/dev/null || true`;
    exec(cmd, (error) => {
      resolve(!error);
    });
  });
}

async function ensurePortAvailable(port) {
  const net = require('net');
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once('error', () => {
      resolve(false);
    });
    tester.once('listening', () => {
      tester.close();
      resolve(true);
    });
    tester.listen(port);
  });
}

async function freePortIfNeeded(port) {
  const available = await ensurePortAvailable(port);
  if (!available) {
    console.log(`  端口 ${port} 被占用，正在释放...`);
    logger.warn(`端口 ${port} 被占用，尝试释放`, { port });
    await killPortProcess(port);
    await new Promise(r => setTimeout(r, 1000));
    const recheck = await ensurePortAvailable(port);
    if (!recheck) {
      console.error(`  ✗ 端口 ${port} 释放失败，请手动处理`);
      logger.error(`端口 ${port} 释放失败`, { port });
      return false;
    }
    console.log(`  ✓ 端口 ${port} 已释放`);
    logger.info(`端口 ${port} 已释放`, { port });
  }
  return true;
}

async function checkLLMConnection() {
  const apiKey = process.env.SILICONFLOW_API_KEY;
  const baseUrl = process.env.SILICONFLOW_API_BASE_URL || 'https://api.siliconflow.cn/v1';
  
  if (!apiKey) {
    console.log('  ✗ SILICONFLOW_API_KEY 未配置，LLM 功能不可用');
    logger.warn('SILICONFLOW_API_KEY 未配置');
    return false;
  }
  
  try {
    const response = await axios.get(`${baseUrl}/models`, {
      headers: { 'Authorization': `Bearer ${apiKey}` },
      timeout: 10000
    });
    
    if (response.status === 200) {
      const model = process.env.PSYCHOLOGY_MODEL || 'Qwen/Qwen3.5-9B';
      const models = response.data?.data || [];
      const modelAvailable = models.some(m => m.id === model);
      
      if (modelAvailable) {
        console.log(`  ✓ LLM API 连接正常，模型 ${model} 可用`);
        logger.info('LLM API 连接检查通过', { model, available: true });
        return true;
      } else {
        console.log(`  ⚠ LLM API 连接正常，但模型 ${model} 不在可用列表中`);
        console.log(`    可用模型数量: ${models.length}，将尝试使用配置的模型`);
        logger.warn('配置的模型不在可用列表中', { model, totalModels: models.length });
        return true;
      }
    }
  } catch (error) {
    const msg = error.code === 'ECONNABORTED' ? '连接超时' : 
                error.code === 'ECONNREFUSED' ? '连接被拒绝' :
                error.response?.status ? `HTTP ${error.response.status}` : error.message;
    console.log(`  ✗ LLM API 连接失败: ${msg}`);
    console.log(`    心理分析和对话功能将不可用，请检查网络和 API 配置`);
    logger.error('LLM API 连接检查失败', { error: msg });
    return false;
  }
  return false;
}

function validateFileName(fileName) {
  if (!fileName || typeof fileName !== 'string') return false;
  if (fileName.includes('..')) return false;
  if (fileName.includes('\\')) return false;
  if (/^[a-zA-Z]:/.test(fileName)) return false;
  if (fileName.startsWith('/')) return false;
  if (!/^[a-zA-Z0-9_\-.\u4e00-\u9fff]+$/.test(fileName)) return false;
  return true;
}

const app = express();
const port = process.env.SERVER_PORT || 8300;

const { autoLoginService } = require('./auto-login.js');
const { multiAccountManager, AccountStatus } = require('./multi-account-login.js');
const { agentListService } = require('./get-agents.js');
const { psychologyAnalyzeService } = require('./psychology-analyze.js');
const { psychologyChatService } = require('./psychology-chat.js');
const { logger, OperationType } = require('./logger');
const { sessionManager } = require('./session-manager');
const { dataManager } = require('./data-manager');
const { securityMiddleware } = require('./security-middleware');
const { GetChatsService } = require('./get-chats.js');
const { syncService } = require('./sync-service');
const syncLogDAO = require('./database/sync-log-dao');
const { initializeDatabase, getDatabaseStats, checkDatabaseIntegrity } = require('./database/init');
const { verifyAdminCredentials, createAdminToken, verifyAdminToken } = require('./lib/admin-auth');
const { registerAdminRoutes } = require('./lib/admin-routes');

app.use(express.static('public'));
app.use(express.json({ limit: '10mb' }));

app.use(securityMiddleware.cors());
app.use(securityMiddleware.logRequest);

const rateLimiter = securityMiddleware.rateLimit({
  windowMs: 60 * 1000,
  maxRequests: 100,
  message: '请求过于频繁，请稍后再试'
});
app.use('/api', rateLimiter);

app.get('/admin.html', (req, res) => {
  res.status(404).send('后台管理页面已迁移至独立端口，请访问 http://localhost:' + (process.env.ADMIN_PORT || 8301) + '/admin.html');
});

// ============ 新增 API 端点 ============

app.get('/api/agents', async (req, res) => {
  try {
    logger.info('获取智能体列表');
    const agents = await agentListService.getAgents();
    logger.logDataAccess('agents', 'all', 'system', 'read', { count: agents.length });
    res.json(agents);
  } catch (error) {
    logger.error('获取智能体列表失败', { error: error.message });
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

app.post('/api/agent/login', async (req, res) => {
  try {
    const { agentName, password, captcha } = req.body;
    
    logger.info('智能体登录验证', { agentName });
    
    const agents = await agentListService.getAgents();
    const agent = agents.find(a => a.name === agentName);
    
    if (!agent) {
      logger.warn('智能体登录失败 - 用户名错误', { agentName });
      return res.json({
        success: false,
        error: '用户名错误，无此用户。'
      });
    }
    
    const isValidPassword = agentListService.validateAgentPassword(agentName, password);
    if (!isValidPassword) {
      logger.warn('智能体登录失败 - 密码错误', { agentName });
      return res.json({
        success: false,
        error: '密码错误。'
      });
    }
    
    logger.audit(OperationType.LOGIN, agentName, {
      success: true,
      ipAddress: req.ip || req.connection.remoteAddress
    });
    
    logger.info('智能体登录成功', { agentName });
    
    res.json({
      success: true,
      message: '登录成功',
      agentName
    });
  } catch (error) {
    logger.error('智能体登录验证失败', { error: error.message });
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

app.post('/api/agent/check-and-sync', async (req, res) => {
  try {
    const { agentName } = req.body;
    
    logger.info('检查并同步智能体数据', { agentName });
    
    if (!agentName) {
      return res.json({
        success: true,
        analysis: EMPTY_ANALYSIS,
        dataSource: 'none',
        fromCache: false,
        syncStatus: 'no_agent',
        message: '未指定智能体名称'
      });
    }
    
    const { RecordDAO } = require('./database/chat-dao');
    const agentDAO = require('./database/agent-dao');
    
    const agents = agentDAO.findByName(agentName);
    if (!agents || agents.length === 0) {
      return res.json({
        success: true,
        analysis: EMPTY_ANALYSIS,
        dataSource: 'none',
        fromCache: false,
        syncStatus: 'agent_not_found',
        message: '未找到该用户，请确认用户名是否正确'
      });
    }
    
    const agentId = agents[0].agent_id;
    
    const recentRecords = RecordDAO.findRecentByAgentId(agentId, 3);
    
    if (recentRecords && recentRecords.length > 0) {
      const result = await psychologyAnalyzeService.getAnalysisFromDatabase(agentName, false);
      
      if (result.success && result.analysis) {
        if (result.noRecentData) {
          result.syncStatus = 'no_recent_data_cached';
          result.message = '近三天没有聊天记录，这是最后一次分析报告';
        } else {
          result.syncStatus = 'cached';
          result.message = '数据已是最新';
        }
        return res.json({
          success: true,
          ...result
        });
      }
      
      const analyzeResult = await psychologyAnalyzeService.analyze(agentName);
      
      if (analyzeResult.success) {
        const response = {
          success: true,
          analysis: analyzeResult.analysis,
          dataSource: analyzeResult.dataSource || 'database',
          analyzedAt: analyzeResult.savedAt,
          fromCache: false,
          syncStatus: 'analyzed',
          message: '已完成心理分析'
        };
        
        if (analyzeResult.noRecentData) {
          response.syncStatus = 'no_recent_data_analyzed';
          response.message = '最近三天没有聊天记录，这是最后三天的聊天分析报告';
          response.noRecentData = true;
        }
        
        return res.json(response);
      } else {
        const history = getLatestHistoryOrEmpty(agentId);
        return res.json({
          success: true,
          analysis: history.analysis,
          dataSource: history.dataSource,
          fromCache: history.fromCache,
          syncStatus: history.hasHistory ? 'history_analysis_failed' : 'analysis_failed',
          message: history.hasHistory
            ? `未查询到该用户近3天的对话记录，这是最近一次分析报告（${history.reportTime}），请确认用户名正确或稍后重试`
            : (analyzeResult.error || '分析失败，请稍后重试')
        });
      }
    }
    
    try {
      logger.info('本地无近期记录，尝试从平台同步', { agentName, agentId });
      
      const syncResult = await syncService.syncAgent(agentId, agentName);
      
      if (syncResult.success && syncResult.recordsCount > 0) {
        const recentAfterSync = RecordDAO.findRecentByAgentId(agentId, 3);
        
        if (recentAfterSync && recentAfterSync.length > 0) {
          logger.info('同步到近三天新记录，开始分析', { agentName, recordsCount: syncResult.recordsCount });
          
          const analyzeResult = await psychologyAnalyzeService.analyze(agentName);
          
          if (analyzeResult.success) {
            return res.json({
              success: true,
              analysis: analyzeResult.analysis,
              dataSource: analyzeResult.dataSource || 'database',
              analyzedAt: analyzeResult.savedAt,
              fromCache: false,
              syncStatus: 'synced_and_analyzed',
              message: '已同步新记录并完成心理分析'
            });
          } else {
            const history = getLatestHistoryOrEmpty(agentId);
            return res.json({
              success: true,
              analysis: history.analysis,
              dataSource: history.dataSource,
              fromCache: history.fromCache,
              syncStatus: history.hasHistory ? 'history_analysis_failed' : 'analysis_failed',
              message: history.hasHistory
                ? `未查询到该用户近3天的对话记录，这是最近一次分析报告（${history.reportTime}），请确认用户名正确或稍后重试`
                : (analyzeResult.error || '分析失败，请稍后重试')
            });
          }
        } else {
          logger.info('同步到记录但近三天无新记录', { agentName, totalRecords: syncResult.recordsCount });
          const history = getLatestHistoryOrEmpty(agentId);
          return res.json({
            success: true,
            analysis: history.analysis,
            dataSource: history.dataSource,
            fromCache: history.fromCache,
            syncStatus: history.hasHistory ? 'history_no_recent_records' : 'no_recent_records',
            message: history.hasHistory
              ? `未查询到该用户近3天的对话记录，这是最近一次分析报告（${history.reportTime}），请确认用户名正确或稍后重试`
              : '未查询到该用户近3天的对话记录'
          });
        }
      } else if (syncResult.success && (syncResult.recordsCount === 0 || syncResult.noRecords)) {
        const history = getLatestHistoryOrEmpty(agentId);
        return res.json({
          success: true,
          analysis: history.analysis,
          dataSource: history.dataSource,
          fromCache: history.fromCache,
          syncStatus: history.hasHistory ? 'history_no_new_records' : 'no_new_records',
          message: history.hasHistory
            ? `未查询到该用户近3天的对话记录，这是最近一次分析报告（${history.reportTime}），请确认用户名正确或稍后重试`
            : '未查询到该用户近3天的对话记录'
        });
      } else {
        const history = getLatestHistoryOrEmpty(agentId);
        return res.json({
          success: true,
          analysis: history.analysis,
          dataSource: history.dataSource,
          fromCache: history.fromCache,
          syncStatus: history.hasHistory ? 'history_sync_failed' : 'sync_failed',
          message: history.hasHistory
            ? `未查询到该用户近3天的对话记录，这是最近一次分析报告（${history.reportTime}），请确认用户名正确或稍后重试`
            : (syncResult.error || '同步失败，请稍后重试')
        });
      }
    } catch (syncError) {
      const errorMsg = syncError.message || '';
      logger.warn('平台同步失败', { agentName, error: errorMsg });
      
      if (errorMsg.includes('未获取到聊天记录') || errorMsg.includes('未找到智能体')) {
        const history = getLatestHistoryOrEmpty(agentId);
        return res.json({
          success: true,
          analysis: history.analysis,
          dataSource: history.dataSource,
          fromCache: history.fromCache,
          syncStatus: history.hasHistory ? 'history_no_records' : 'no_records',
          message: history.hasHistory
            ? `未查询到该用户近3天的对话记录，这是最近一次分析报告（${history.reportTime}），请确认用户名正确或稍后重试`
            : '未查询到该用户近3天的对话记录'
        });
      }
      
      if (errorMsg.includes('正在进行中')) {
        return res.json({
          success: true,
          analysis: EMPTY_ANALYSIS,
          dataSource: 'none',
          fromCache: false,
          syncStatus: 'sync_busy',
          message: '同步任务正在进行中，请稍后重试'
        });
      }
      
      const history = getLatestHistoryOrEmpty(agentId);
      return res.json({
        success: true,
        analysis: history.analysis,
        dataSource: history.dataSource,
        fromCache: history.fromCache,
        syncStatus: history.hasHistory ? 'history_sync_error' : 'sync_error',
        message: history.hasHistory
          ? `未查询到该用户近3天的对话记录，这是最近一次分析报告（${history.reportTime}），请确认用户名正确或稍后重试`
          : '同步失败，请稍后重试'
      });
    }
    
  } catch (error) {
    logger.error('检查并同步失败', { error: error.message });
    res.json({
      success: true,
      analysis: EMPTY_ANALYSIS,
      dataSource: 'none',
      fromCache: false,
      syncStatus: 'error',
      message: '系统错误，请稍后重试'
    });
  }
});

app.get('/api/psychology/analyze', async (req, res) => {
  try {
    const { agentName, force } = req.query;
    
    logger.info('心理分析数据读取请求', { agentName, force });
    
    if (!agentName) {
      return res.json({
        success: false,
        error: '未指定智能体名称'
      });
    }
    
    const result = await psychologyAnalyzeService.getAnalysisFromDatabase(agentName, force === 'true');
    
    if (result.success) {
      logger.logDataAccess('analysis', agentName, 'system', 'read', { 
        dataSource: result.dataSource,
        fromCache: result.fromCache 
      });
      res.json({
        success: true,
        analysis: result.analysis,
        dataSource: result.dataSource,
        analyzedAt: result.analyzedAt,
        fromCache: result.fromCache,
        syncTime: result.syncTime,
        lastMessageTime: result.lastMessageTime,
        cacheReason: result.cacheReason
      });
    } else {
      const agentDAO = require('./database/agent-dao');
      const agents = agentDAO.findByName(agentName);
      if (agents && agents.length > 0) {
        const history = getLatestHistoryOrEmpty(agents[0].agent_id);
        res.json({
          success: true,
          analysis: history.analysis,
          dataSource: history.dataSource,
          fromCache: history.fromCache,
          analyzedAt: history.hasHistory ? history.reportTime : undefined,
          cacheReason: result.error || 'no_data'
        });
      } else {
        res.json({
          success: true,
          analysis: EMPTY_ANALYSIS,
          dataSource: 'none',
          fromCache: false,
          cacheReason: result.error || 'no_data'
        });
      }
    }
  } catch (error) {
    logger.error('心理分析数据读取失败', { error: error.message });
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

app.post('/api/psychology/analyze', async (req, res) => {
  try {
    const { agentName } = req.body;
    
    logger.info('心理分析请求', { agentName });
    
    if (!agentName) {
      return res.json({
        success: false,
        error: '未指定智能体名称'
      });
    }
    
    const latestAnalysis = psychologyAnalyzeService.getLatestAnalysis(agentName);
    
    if (latestAnalysis.success) {
      logger.info('返回缓存的分析结果', { agentName });
      logger.logDataAccess('analysis', agentName, 'system', 'read', { fromCache: true });
      return res.json({
        success: true,
        analysis: latestAnalysis.analysis,
        fromCache: true,
        analyzedAt: latestAnalysis.analyzedAt
      });
    }
    
    const result = await psychologyAnalyzeService.analyze(agentName);
    
    if (result.success) {
      logger.logDataAccess('analysis', agentName, 'system', 'write');
      res.json({
        success: true,
        analysis: result.analysis,
        fromCache: false,
        savedAt: result.savedAt
      });
    } else {
      const agentDAO = require('./database/agent-dao');
      const agents = agentDAO.findByName(agentName);
      if (agents && agents.length > 0) {
        const history = getLatestHistoryOrEmpty(agents[0].agent_id);
        res.json({
          success: true,
          analysis: history.analysis,
          dataSource: history.dataSource,
          fromCache: history.fromCache,
          analyzedAt: history.hasHistory ? history.reportTime : undefined,
          syncStatus: history.hasHistory ? 'history_analysis_failed' : 'analysis_failed',
          message: history.hasHistory
            ? `分析失败，这是最近一次分析报告（${history.reportTime}）`
            : (result.error || '分析失败')
        });
      } else {
        res.json({
          success: false,
          error: result.error
        });
      }
    }
  } catch (error) {
    logger.error('心理分析失败', { error: error.message });
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

app.post('/api/psychology/chat', async (req, res) => {
  try {
    const { message, agentName, conversationHistory } = req.body;
    
    logger.info('心理咨询聊天', { 
      messagePreview: message.substring(0, 50),
      agentName 
    });
    
    if (!message || !agentName) {
      return res.json({
        success: false,
        error: '参数不完整'
      });
    }
    
    const result = await psychologyChatService.chat({
      message,
      agentName,
      conversationHistory: conversationHistory || []
    });
    
    if (result.success) {
      logger.logDataAccess('chat', agentName, 'system', 'write');
      res.json(result);
    } else {
      res.json({
        success: false,
        error: result.error
      });
    }
  } catch (error) {
    logger.error('心理咨询聊天失败', { error: error.message });
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// 5. 验证码（已有，保留）
app.get('/api/captcha', async (req, res) => {
  let browser;
  try {
    logger.info('获取验证码');
    browser = await require('puppeteer').launch({
      headless: 'new',
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
      defaultViewport: null
    });

    const page = await browser.newPage();

    await page.goto('https://xiaozhi.me/login', {
      waitUntil: 'networkidle2',
      timeout: 30000
    });

    await new Promise(resolve => setTimeout(resolve, 2000));

    const captchaInfo = await page.evaluate(() => {
      const allImages = document.querySelectorAll('img');
      
      const captchaInputs = document.querySelectorAll('input[captcha], input[name*="captcha"], input[name*="code"], input[name*="verify"]');
      
      for (const input of captchaInputs) {
        const parent = input.parentElement;
        if (parent) {
          const imgs = parent.querySelectorAll('img');
          if (imgs.length > 0) {
            const img = imgs[0];
            const rect = img.getBoundingClientRect();
            return {
              found: true,
              selector: `img[src="${img.src}"]`,
              rect: {
                x: rect.left,
                y: rect.top,
                width: rect.width,
                height: rect.height
              }
            };
          }
        }
      }
      
      for (let i = 0; i < allImages.length; i++) {
        const img = allImages[i];
        const src = img.src || '';
        
        if (src.startsWith('blob:')) {
          const rect = img.getBoundingClientRect();
          return {
            found: true,
            selector: `img[src="${src}"]`,
            rect: {
              x: rect.left,
              y: rect.top,
              width: rect.width,
              height: rect.height
            }
          };
        }
      }
      
      return { found: false };
    });

    if (captchaInfo.found) {
      const screenshot = await page.screenshot({
        clip: captchaInfo.rect,
        type: 'jpeg',
        quality: 90
      });
      
      const screenshotBase64 = screenshot.toString('base64');
      
      res.json({
        success: true,
        captchaImage: screenshotBase64
      });
    } else {
      res.json({
        success: false,
        error: '未找到验证码图片，可直接提交'
      });
    }
  } catch (error) {
    logger.error('验证码获取失败', { error: error.message });
    res.status(500).json({
      success: false,
      error: error.message
    });
  } finally {
    if (browser) {
      try {
        await browser.close();
      } catch (closeError) {
        logger.error('关闭浏览器失败', { error: closeError.message });
      }
    }
  }
});

// ============ 保留原有 API 端点 ============

// 检查会话状态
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

  try {
    const { multiAccountManager } = require('./multi-account-login');
    const loggedInAccounts = multiAccountManager.getLoggedInAccounts();
    if (loggedInAccounts.length > 0) {
      return { logged: true, username: loggedInAccounts[0] };
    }
  } catch (e) {}

  return { logged: false, username: null };
}

function checkData() {
  const dataPath = path.join(__dirname, 'data');
  if (!fs.existsSync(dataPath)) {
    return false;
  }
  
  const files = fs.readdirSync(dataPath);
  return files.some(file => file.endsWith('_latest.json') && file.startsWith('agent'));
}

function checkAnalysis() {
  const analysisPath = path.join(__dirname, 'data', 'analysis', 'analysis-latest.json');
  return fs.existsSync(analysisPath);
}

// 获取聊天记录文件列表
app.get('/api/get-data-files', (req, res) => {
  try {
    const dataPath = path.join(__dirname, 'data');
    if (fs.existsSync(dataPath)) {
      const files = fs.readdirSync(dataPath)
        .filter(file => file.endsWith('.json') && file.startsWith('agent') && !file.includes('analysis'))
        .sort()
        .reverse();
      res.json(files);
    } else {
      res.json([]);
    }
  } catch (error) {
    res.json([]);
  }
});

// 获取分析结果文件列表
app.get('/api/get-analysis-files', (req, res) => {
  try {
    const dataPath = path.join(__dirname, 'data', 'analysis');
    if (fs.existsSync(dataPath)) {
      const files = fs.readdirSync(dataPath)
        .filter(file => file.endsWith('.json') && file.includes('analysis'))
        .sort()
        .reverse();
      res.json(files);
    } else {
      res.json([]);
    }
  } catch (error) {
    res.json([]);
  }
});

// 查看指定聊天记录文件
app.get('/api/view-data', (req, res) => {
  try {
    const file = req.query.file;
    if (!file) {
      return res.status(400).json({ success: false, error: '未指定文件' });
    }
    if (!validateFileName(file)) {
      return res.status(400).json({ success: false, error: '无效的文件名' });
    }
    const dataPath = path.join(__dirname, 'data', file);
    if (fs.existsSync(dataPath)) {
      const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
      res.json(data);
    } else {
      res.json({ error: '文件不存在' });
    }
  } catch (error) {
    res.json({ error: error.message });
  }
});

// 查看指定分析结果文件
app.get('/api/view-analysis', (req, res) => {
  try {
    const file = req.query.file;
    if (!file) {
      return res.status(400).json({ success: false, error: '未指定文件' });
    }
    if (!validateFileName(file)) {
      return res.status(400).json({ success: false, error: '无效的文件名' });
    }
    const dataPath = path.join(__dirname, 'data', 'analysis', file);
    if (fs.existsSync(dataPath)) {
      const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
      res.json(data);
    } else {
      res.json({ error: '文件不存在' });
    }
  } catch (error) {
    res.json({ error: error.message });
  }
});

// 状态检查端点
app.get('/api/status', (req, res) => {
  const session = checkSession();
  res.json({
    session: session.logged,
    username: session.username,
    data: checkData(),
    analysis: checkAnalysis()
  });
});

// 原有 API 保留（用于后台管理）
app.post('/api/login', (req, res) => {
  exec('node manual-login.js', { cwd: __dirname }, (error, stdout, stderr) => {
    let output = stdout || stderr || '';
    
    if (error) {
      res.json({ 
        success: false, 
        error: '登录失败：' + error.message,
        output: output.substring(0, 1000)
      });
      return;
    }
    
    res.json({ 
      success: true, 
      message: '登录完成，请检查浏览器窗口',
      output: output.substring(0, 1000)
    });
  });
});

app.post('/api/get-chats', (req, res) => {
  console.log('[API] 开始执行 get-chats.js');
  
  const child = exec('node get-chats.js', { 
    cwd: __dirname,
    timeout: 60000
  }, (error, stdout, stderr) => {
    let output = (stdout || '') + (stderr || '');
    
    if (error) {
      res.json({ 
        success: false, 
        error: '获取失败：' + error.message,
        output: output.substring(0, 2000)
      });
      return;
    }
    
    res.json({ 
      success: true, 
      message: '获取聊天记录完成',
      output: output.substring(0, 2000)
    });
  });
  
  if (child.stdout) {
    child.stdout.on('data', (data) => {
      console.log('[get-chats] ' + data.toString());
    });
  }
  if (child.stderr) {
    child.stderr.on('data', (data) => {
      console.error('[get-chats] ' + data.toString());
    });
  }
});

app.post('/api/process-chats', (req, res) => {
  const dataFile = req.query.file || '';
  
  let command = 'node process-chats.js';
  if (dataFile) {
    command += ` "${dataFile}"`;
  }
  
  exec(command, { cwd: __dirname }, (error, stdout, stderr) => {
    let output = stdout || stderr || '';
    
    if (error) {
      res.json({ 
        success: false, 
        error: '分析失败：' + error.message,
        output: output.substring(0, 1000)
      });
      return;
    }
    
    res.json({ 
      success: true, 
      message: '分析聊天记录完成',
      output: output.substring(0, 1000)
    });
  });
});

// ============ 新增 API 端点 ============

// 6. kaizz 自动登录
app.post('/api/kaizz/login', async (req, res) => {
  try {
    console.log('[API] 开始 kaizz 自动登录...');
    
    const loginResult = await autoLoginService.login();
    
    if (loginResult.success) {
      console.log('[API] kaizz 自动登录成功，用户名:', loginResult.username);
      res.json({
        success: true,
        message: '自动登录成功',
        username: loginResult.username,
        sessionSavedAt: loginResult.sessionSavedAt
      });
    } else {
      console.log('[API] kaizz 自动登录失败:', loginResult.error);
      res.json({
        success: false,
        error: loginResult.error
      });
    }
  } catch (error) {
    console.error('[API] kaizz 自动登录失败:', error.message);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// 7. 获取聊天记录（智能体登录后）
app.post('/api/chats/get', async (req, res) => {
  try {
    const { agentName } = req.body;
    
    console.log('[API] 获取聊天记录请求:', agentName || '所有智能体');
    
    // 检查会话状态
    const session = checkSession();
    if (!session.logged) {
      return res.json({
        success: false,
        error: '会话已过期，请先登录'
      });
    }
    
    // 执行获取聊天记录的脚本
    const { exec } = require('child_process');
    
    const child = exec('node get-chats.js', { 
      cwd: __dirname,
      timeout: 300000 // 5 分钟超时
    }, (error, stdout, stderr) => {
      let output = (stdout || '') + (stderr || '');
      
      if (error) {
        res.json({ 
          success: false, 
          error: '获取失败：' + error.message,
          output: output.substring(0, 2000)
        });
        return;
      }
      
      // 解析输出，获取生成的文件列表
      const fileMatches = output.match(/已保存到：[^\n]+/g) || [];
      const savedFiles = fileMatches.map(m => m.replace('已保存到：', '').trim());
      
      res.json({ 
        success: true, 
        message: '获取聊天记录完成',
        output: output.substring(0, 2000),
        savedFiles: savedFiles
      });
    });
    
    if (child.stdout) {
      child.stdout.on('data', (data) => {
        console.log('[get-chats] ' + data.toString());
      });
    }
    if (child.stderr) {
      child.stderr.on('data', (data) => {
        console.error('[get-chats] ' + data.toString());
      });
    }
  } catch (error) {
    console.error('[API] 获取聊天记录失败:', error.message);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// 8. 会话状态检查端点（增强版）
app.get('/api/session/check', (req, res) => {
  try {
    const session = checkSession();
    const dataFiles = checkData();
    const analysisExists = checkAnalysis();
    
    const dataPath = path.join(__dirname, 'data');
    let latestFiles = [];
    if (fs.existsSync(dataPath)) {
      latestFiles = fs.readdirSync(dataPath)
        .filter(file => file.endsWith('_latest.json') && file.startsWith('agent'))
        .map(file => ({
          filename: file,
          agentName: file.replace('_latest.json', ''),
          modifiedAt: fs.statSync(path.join(dataPath, file)).mtime.toISOString()
        }));
    }
    
    res.json({
      success: true,
      logged: session.logged,
      username: session.username,
      hasData: dataFiles,
      hasAnalysis: analysisExists,
      latestDataFiles: latestFiles,
      checkedAt: new Date().toISOString()
    });
  } catch (error) {
    logger.error('会话状态检查失败', { error: error.message });
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// ============ 安全和日志 API 端点 ============
const securityRoutes = require('./routes/security');
app.use('/api/security', securityRoutes);

app.post('/api/database/migrate', async (req, res) => {
  try {
    logger.info('数据迁移请求');
    
    const { version, dryRun = false } = req.body;
    
    const { getDatabase } = require('./database/init');
    const { runMigrations, getPendingMigrations, getCurrentDbVersion, getLatestVersion } = require('./database/migration');
    
    const db = getDatabase();
    const currentVersion = getCurrentDbVersion(db);
    const latestVersion = getLatestVersion();
    
    if (currentVersion >= latestVersion) {
      return res.json({
        success: true,
        message: '数据库已是最新版本，无需迁移',
        currentVersion,
        latestVersion
      });
    }
    
    const pendingMigrations = getPendingMigrations(db);
    
    if (dryRun) {
      return res.json({
        success: true,
        message: '预检查模式，以下迁移将被执行',
        currentVersion,
        latestVersion,
        pendingMigrations: pendingMigrations.map(m => ({
          version: m.version,
          description: m.description
        }))
      });
    }
    
    logger.info('开始数据库迁移', { 
      fromVersion: currentVersion, 
      toVersion: latestVersion 
    });
    
    const migrationResult = runMigrations(db);
    
    if (migrationResult.success) {
      logger.info('数据库迁移成功', { 
        migrated: migrationResult.migrated,
        results: migrationResult.results 
      });
      
      res.json({
        success: true,
        message: `成功迁移 ${migrationResult.migrated} 个版本`,
        previousVersion: currentVersion,
        currentVersion: latestVersion,
        migrated: migrationResult.migrated,
        details: migrationResult.results
      });
    } else {
      logger.error('数据库迁移失败', { 
        error: migrationResult.error,
        failedAt: migrationResult.failedAt 
      });
      
      res.json({
        success: false,
        error: migrationResult.error,
        failedAt: migrationResult.failedAt,
        partialResults: migrationResult.results
      });
    }
  } catch (error) {
    logger.error('数据迁移失败', { error: error.message });
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

app.post('/api/database/clear-agents', async (req, res) => {
  try {
    const agentDAO = require('./database/agent-dao');
    const { getDatabase } = require('./database/init');
    
    const db = getDatabase();
    const countBefore = agentDAO.count();
    
    const deleteStmt = db.prepare('DELETE FROM agents');
    const result = deleteStmt.run();
    
    logger.info('智能体数据已清理', { deletedCount: countBefore });
    
    res.json({
      success: true,
      message: '智能体数据已清理',
      deletedCount: countBefore
    });
  } catch (error) {
    logger.error('清理智能体数据失败', { error: error.message });
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

app.post('/api/admin/login', (req, res) => {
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

registerAdminRoutes(app, { verifyAdminToken, checkSession, requireAuth: false });

app.use((err, req, res, next) => {
  logger.error('未处理的异常', { 
    error: err.message, 
    stack: err.stack,
    path: req.path,
    method: req.method
  });
  res.status(500).json({
    success: false,
    error: '服务器内部错误'
  });
});

// ============ 启动服务器 ============

// 启动服务器（不自动登录，等待用户访问时再登录）
async function startServer() {
  console.log('\n=== 青少年心理健康监护系统启动 ===\n');
  
  logger.info('系统启动中...');
  
  const port = process.env.SERVER_PORT || 8300;
  const adminPort = process.env.ADMIN_PORT || 8301;
  const SYNC_INTERVAL = parseInt(process.env.SYNC_INTERVAL) || 60;
  const SYNC_ENABLED = process.env.SYNC_ENABLED === 'true';
  const AUTO_LOGIN_ON_START = process.env.AUTO_LOGIN_ON_START === 'true';
  const AUTO_SYNC_ON_START = process.env.AUTO_SYNC_ON_START === 'true';
  
  let syncIntervalId = null;
  
  try {
    console.log('[启动步骤 1/7] 检查端口占用...');
    const portOk = await freePortIfNeeded(port);
    if (!portOk) {
      console.error(`\n✗ 端口 ${port} 无法释放，启动终止`);
      process.exit(1);
    }
    const adminPortOk = await freePortIfNeeded(adminPort);
    if (!adminPortOk) {
      console.error(`\n✗ 端口 ${adminPort} 无法释放，启动终止`);
      process.exit(1);
    }
    console.log('  ✓ 端口检查完成');
    
    console.log('[启动步骤 2/7] 检查 LLM API 连通性...');
    const llmOk = await checkLLMConnection();
    if (!llmOk) {
      console.log('  ⚠ LLM API 不可用，心理分析和对话功能将受限');
    }
    
    console.log('[启动步骤 3/7] 初始化数据库...');
    logger.info('初始化数据库');
    initializeDatabase();
    console.log('✓ 数据库初始化完成');
    
    const staleCount = syncLogDAO.cleanupStaleRunning();
    if (staleCount.changes > 0) {
      console.log(`✓ 清理了 ${staleCount.changes} 条中断的同步记录`);
      logger.info('清理中断的同步记录', { count: staleCount.changes });
    }
    
    console.log('[启动步骤 4/7] 检查数据迁移...');
    logger.info('检查数据迁移');
    const migrationResult = dataManager.migrateExistingData();
    if (migrationResult.success && migrationResult.migratedCount > 0) {
      console.log(`✓ 数据迁移完成，共迁移 ${migrationResult.migratedCount} 个文件`);
      logger.info('数据迁移完成', { migratedCount: migrationResult.migratedCount });
    } else {
      console.log('✓ 无需迁移数据');
    }
    
    if (AUTO_LOGIN_ON_START) {
      console.log('[启动步骤 5/7] 执行自动登录...');
      logger.info('开始自动登录');

      const accountList = multiAccountManager.getAccountList();
      if (accountList.length > 1) {
        console.log(`[多账户模式] 检测到 ${accountList.length} 个账户，执行批量登录`);
        const batchResult = await multiAccountManager.loginAll();
        if (batchResult.successCount > 0) {
          console.log(`✓ 批量登录完成: 成功 ${batchResult.successCount}/${batchResult.total}`);
          logger.info('批量自动登录完成', {
            total: batchResult.total,
            success: batchResult.successCount,
            failed: batchResult.failCount
          });
        } else {
          console.log('✗ 批量登录全部失败');
          logger.error('批量自动登录全部失败');
        }
      } else {
        const loginResult = await autoLoginService.login();
        if (loginResult.success) {
          console.log(`✓ 自动登录成功，用户: ${loginResult.username}`);
          logger.info('自动登录成功', { username: loginResult.username });
        } else {
          console.log('✗ 自动登录失败:', loginResult.error);
          logger.error('自动登录失败', { error: loginResult.error });
          console.log('  系统将继续启动，但部分功能可能受限');
          console.log('  请稍后手动登录: POST /api/kaizz/login');
        }
      }

      if (AUTO_SYNC_ON_START) {
        console.log('[启动步骤 6/7] 获取智能体名称列表...');
        logger.info('开始获取智能体名称列表');
        
        try {
          const agentsResult = await agentListService.getAgents({ refresh: true });
          console.log(`✓ 智能体名称列表获取完成: ${agentsResult.length} 个智能体`);
          logger.info('智能体名称列表获取完成', { count: agentsResult.length });
        } catch (fetchError) {
          console.log('✗ 获取智能体名称列表失败:', fetchError.message);
          logger.error('获取智能体名称列表失败', { error: fetchError.message });
        }
      } else {
        console.log('[启动步骤 6/7] 跳过获取智能体名称列表（已禁用）');
        logger.info('跳过获取智能体名称列表');
      }
      
      if (SYNC_ENABLED) {
        console.log('[启动步骤 7/7] 启动定时同步任务...');
        logger.info('启动定时同步任务', { interval: SYNC_INTERVAL });
        
        let isSyncRunning = false;
        
        const syncTask = async () => {
          if (isSyncRunning) {
            console.log('[定时同步] 上一次同步仍在运行，跳过本次执行');
            return;
          }
          
          isSyncRunning = true;
          
          try {
            console.log('\n[定时同步] 开始执行定时数据同步...');
            logger.info('定时同步开始');
            
            const result = await syncService.syncAllAgents();
            
            if (result.success) {
              console.log(`[定时同步] 完成: ${result.totalAgents} 个智能体, ${result.totalRecords} 条消息`);
              logger.info('定时同步完成', {
                agents: result.totalAgents,
                messages: result.totalRecords
              });
            } else {
              console.log('[定时同步] 失败:', result.error);
              logger.error('定时同步失败', { error: result.error });
            }
          } catch (error) {
            console.error('[定时同步] 异常:', error.message);
            logger.error('定时同步异常', { error: error.message });
          } finally {
            isSyncRunning = false;
          }
        };
        
        syncIntervalId = setInterval(syncTask, SYNC_INTERVAL * 60 * 1000);
        console.log(`✓ 定时同步任务已启动，间隔: ${SYNC_INTERVAL} 分钟`);
      } else {
        console.log('[启动步骤 7/7] 跳过定时同步任务（已禁用）');
        logger.info('跳过定时同步任务');
      }
    } else {
      console.log('[启动步骤 5/7] 跳过自动登录（已禁用）');
      console.log('[启动步骤 6/7] 跳过首次数据同步（依赖登录）');
      console.log('[启动步骤 7/7] 跳过定时同步任务（依赖登录）');
      logger.info('跳过自动登录和数据同步');
    }
    
    const server = app.listen(port, () => {
      console.log(`\n✓ 服务器运行在 http://localhost:${port}`);
      console.log(`✓ 前端登录页面：http://localhost:${port}/`);
      console.log(`✓ 后台管理页面：http://localhost:${adminPort}/admin.html\n`);
      
      logger.info(`服务器启动成功`, { 
        port, 
        url: `http://localhost:${port}`,
        syncEnabled: SYNC_ENABLED,
        syncInterval: SYNC_INTERVAL,
        autoLogin: AUTO_LOGIN_ON_START,
        autoSync: AUTO_SYNC_ON_START,
        llmAvailable: llmOk
      });
      
      console.log('=== 可用的 API 端点 ===');
      console.log('POST /api/kaizz/login - kaizz 自动登录');
      console.log('POST /api/chats/get - 获取聊天记录（需要先登录）');
      console.log('GET  /api/session/check - 会话状态检查');
      console.log('POST /api/agent/login - 智能体登录验证');
      console.log('GET  /api/agents - 获取智能体列表');
      console.log('POST /api/psychology/analyze - 心理分析');
      console.log('POST /api/psychology/chat - 心理咨询聊天');
      console.log('GET  /api/status - 系统状态检查');
      console.log('GET  /api/security/logs - 查看系统日志');
      console.log('GET  /api/security/logs/audit - 查看审计日志');
      console.log('GET  /api/security/info - 安全信息');
      console.log('GET  /api/data/stats - 数据统计');
      console.log('--- 多账户管理 API ---');
      console.log('GET  /api/accounts - 获取所有账户列表');
      console.log('GET  /api/accounts/status - 获取所有账户状态');
      console.log('POST /api/accounts/login - 单账户登录');
      console.log('POST /api/accounts/login-all - 一键登录所有账户');
      console.log('POST /api/accounts/login-all-sync - 一键登录（同步等待）');
      console.log('POST /api/accounts/logout - 单账户登出');
      console.log('POST /api/accounts/relogin - 单账户重新登录');
      console.log('--- 系统管理 API ---');
      console.log('GET  /api/system/status - 系统状态查询');
      console.log('GET  /api/sync/status - 同步状态查询');
      console.log('POST /api/sync/trigger - 手动触发同步');
      console.log('GET  /api/database/stats - 数据库统计');
      console.log('POST /api/database/backup - 数据库备份');
      console.log('POST /api/database/migrate - 数据迁移');
      console.log('========================\n');
      
      if (SYNC_ENABLED && syncIntervalId) {
        console.log(`[定时任务] 数据同步任务运行中，间隔: ${SYNC_INTERVAL} 分钟\n`);
      }
    });
    
    server.on('error', (error) => {
      if (error.code === 'EADDRINUSE') {
        logger.error(`端口 ${port} 启动时仍被占用`, { port });
        console.error(`\n✗ 端口 ${port} 启动时仍被占用，请重试或手动释放\n`);
      } else {
        logger.error('服务器启动失败', { error: error.message });
        console.error(`\n✗ 服务器启动失败：${error.message}\n`);
      }
      process.exit(1);
    });
    
    const { startAdminServer } = require('./admin-server');
    startAdminServer();
    
  } catch (error) {
    console.error('✗ 系统启动失败:', error.message);
    logger.error('系统启动失败', { error: error.message, stack: error.stack });
    
    if (syncIntervalId) {
      clearInterval(syncIntervalId);
    }
    
    process.exit(1);
  }
}

startServer().catch(error => {
  console.error('启动失败:', error.message);
  logger.error('启动失败', { error: error.message });
  process.exit(1);
});
test
