const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
require('dotenv').config();

const sessionDao = require('./database/session-dao');

const XIAOZHI_USERNAME = process.env.XIAOZHI_USERNAME;
const XIAOZHI_PASSWORD = process.env.XIAOZHI_PASSWORD;
const CAPTCHA_VISION_MODEL = process.env.CAPTCHA_VISION_MODEL || 'Qwen/Qwen3-VL-8B-Instruct';

if (!XIAOZHI_USERNAME || !XIAOZHI_PASSWORD) {
  console.error('错误: 未配置小智平台登录凭据!');
  console.error('请在 .env 文件中设置 XIAOZHI_USERNAME 和 XIAOZHI_PASSWORD');
}

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

const LoginStatus = {
  LOGGED_IN: 'logged_in',
  LOGGED_OUT: 'logged_out',
  SESSION_EXPIRED: 'session_expired',
  LOGGING_IN: 'logging_in',
  ERROR: 'error'
};

/**
 * 平台自动登录模块
 * 后台静默登录，自动识别验证码
 * 支持会话验证、自动重新登录和状态查询
 */
class AutoLoginService extends EventEmitter {
  constructor() {
    super();
    this.sessionPath = path.join(__dirname, 'session', 'session.json');
    this.sessionDir = path.dirname(this.sessionPath);
    this.maxRetries = 3;
    this.currentStatus = LoginStatus.LOGGED_OUT;
    this.lastCheckTime = null;
    this.autoReloginEnabled = true;
    this.sessionMaxAge = 24 * 60 * 60 * 1000;
    this.isRelogining = false;
    this.loginPromise = null;
  }

  /**
   * 更新登录状态并触发事件
   */
  updateStatus(status, data = {}) {
    const oldStatus = this.currentStatus;
    this.currentStatus = status;
    this.lastCheckTime = new Date();
    
    console.log(`[登录状态] ${oldStatus} -> ${status}`, data);
    
    this.emit('statusChange', { oldStatus, newStatus: status, ...data });
    
    switch (status) {
      case LoginStatus.LOGGED_IN:
        this.emit('loggedIn', { username: data.username, autoRelogin: data.autoRelogin || false });
        break;
      case LoginStatus.LOGGED_OUT:
        this.emit('loggedOut', { reason: data.reason, clearedFrom: data.clearedFrom });
        break;
      case LoginStatus.SESSION_EXPIRED:
        this.emit('sessionExpired', { reason: data.reason, source: data.source });
        break;
      case LoginStatus.LOGGING_IN:
        this.emit('loggingIn', { attempt: data.attempt, reason: data.reason });
        break;
      case LoginStatus.ERROR:
        this.emit('loginError', { error: data.error, attempt: data.attempt });
        break;
    }
    
    if (status === LoginStatus.SESSION_EXPIRED && this.autoReloginEnabled && !this.isRelogining) {
      console.log('[自动登录] 会话已过期，开始自动重新登录...');
      // 使用 setImmediate 避免阻塞 updateStatus 的调用链，防止递归
      setImmediate(() => {
        this.relogin().catch(err => {
          console.error('[自动登录] 自动重新登录失败:', err.message);
        });
      });
    }
  }

  /**
   * 检查会话是否有效
   * @param {Page} page - Puppeteer page 对象
   * @returns {Promise<{valid: boolean, reason?: string}>}
   */
  async isSessionValid(page) {
    try {
      await page.goto('https://xiaozhi.me/console/agents', {
        waitUntil: 'domcontentloaded',
        timeout: 15000
      });
      await sleep(2000);
      
      const currentUrl = page.url();
      
      if (currentUrl.includes('/login')) {
        return { valid: false, reason: 'redirected_to_login' };
      }
      
      const isLoginSuccess = await page.evaluate(() => {
        const cookies = document.cookie;
        const hasToken = cookies.includes('token') || cookies.includes('session') || cookies.includes('auth');
        
        const userElements = document.querySelectorAll('[class*="user"], [class*="name"], .ant-avatar, .user-name, .username');
        let hasUserElement = false;
        for (const el of userElements) {
          const text = el.textContent?.trim();
          if (text && text.length > 0 && text.length < 50) {
            hasUserElement = true;
            break;
          }
        }
        
        return hasToken || hasUserElement;
      });
      
      if (!isLoginSuccess) {
        return { valid: false, reason: 'no_auth_info' };
      }
      
      return { valid: true };
    } catch (error) {
      return { valid: false, reason: `error: ${error.message}` };
    }
  }

  /**
   * 检查本地会话文件是否仍然有效
   * @returns {Promise<{valid: boolean, reason?: string}>}
   */
  async checkLocalSessionValid() {
    try {
      const dbSession = sessionDao.getLatestSession(XIAOZHI_USERNAME);
      
      if (dbSession && dbSession.status === 'active') {
        const savedAt = new Date(dbSession.saved_at);
        const now = new Date();
        const age = now - savedAt;
        
        if (age > this.sessionMaxAge) {
          sessionDao.markExpired(dbSession.id);
          this.emit('sessionExpired', { source: 'database', sessionId: dbSession.id, reason: 'max_age_exceeded' });
          return { valid: false, reason: 'session_expired', age, source: 'database' };
        }
        
        if (dbSession.expires_at) {
          const expiresAt = new Date(dbSession.expires_at);
          if (now > expiresAt) {
            sessionDao.markExpired(dbSession.id);
            this.emit('sessionExpired', { source: 'database', sessionId: dbSession.id, reason: 'expires_at_passed' });
            return { valid: false, reason: 'session_expired', expiresAt: dbSession.expires_at, source: 'database' };
          }
        }
        
        const cookies = dbSession.cookies ? JSON.parse(dbSession.cookies) : [];
        if (!cookies || cookies.length === 0) {
          return { valid: false, reason: 'no_cookies', source: 'database' };
        }
        
        const sessionData = {
          id: dbSession.id,
          cookies: cookies,
          localStorage: dbSession.local_storage ? JSON.parse(dbSession.local_storage) : {},
          username: dbSession.username,
          savedAt: dbSession.saved_at,
          expiresAt: dbSession.expires_at,
          source: 'database'
        };
        
        return { valid: true, sessionData, source: 'database' };
      }
    } catch (dbError) {
      console.error('检查数据库会话失败:', dbError.message);
      this.emit('sessionCheckError', { source: 'database', error: dbError.message });
    }
    
    if (!fs.existsSync(this.sessionPath)) {
      return { valid: false, reason: 'no_session_file', source: 'file' };
    }
    
    try {
      const sessionData = JSON.parse(fs.readFileSync(this.sessionPath, 'utf8'));
      const savedAt = new Date(sessionData.savedAt);
      const now = new Date();
      const age = now - savedAt;
      
      if (age > this.sessionMaxAge) {
        return { valid: false, reason: 'session_expired', age, source: 'file' };
      }
      
      if (!sessionData.cookies || sessionData.cookies.length === 0) {
        return { valid: false, reason: 'no_cookies', source: 'file' };
      }
      
      sessionData.source = 'file';
      return { valid: true, sessionData, source: 'file' };
    } catch (error) {
      return { valid: false, reason: `parse_error: ${error.message}`, source: 'file' };
    }
  }

  /**
   * 获取并识别验证码
   */
  async getCaptchaInfo(page) {
    try {
      const captchaInfo = await page.evaluate(() => {
        const allImages = document.querySelectorAll('img');
        
        for (let i = 0; i < allImages.length; i++) {
          const img = allImages[i];
          const src = img.src || '';
          const rect = img.getBoundingClientRect();
          
          if (rect.width > 50 && rect.height > 20 && (src.startsWith('blob:') || src.includes('captcha') || src.includes('verify') || src.includes('code'))) {
            console.log('找到验证码图片:', {
              index: i,
              src: src.substring(0, 100),
              size: `${rect.width}x${rect.height}`
            });
            return {
              found: true,
              src: src,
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

      return captchaInfo;
    } catch (error) {
      console.error('获取验证码信息失败:', error.message);
      return { found: false };
    }
  }

  /**
   * 自动识别验证码（简单策略：尝试常见验证码字符）
   * 实际项目中可集成 OCR 服务
   */
  async recognizeCaptcha(page, captchaInfo) {
    // 策略 1: 尝试使用硅基流动 API 识别验证码图片
    try {
      if (captchaInfo.found && captchaInfo.rect) {
        const rect = captchaInfo.rect;
        
        if (!rect.width || !rect.height || rect.width <= 0 || rect.height <= 0) {
          console.log('验证码区域尺寸无效:', rect);
          throw new Error('验证码区域尺寸无效');
        }
        
        console.log('验证码区域:', rect);
        
        // 截取验证码图片
        const screenshot = await page.screenshot({
          clip: {
            x: Math.round(rect.x),
            y: Math.round(rect.y),
            width: Math.round(rect.width),
            height: Math.round(rect.height)
          },
          type: 'jpeg',
          quality: 90
        });
        
        const base64Image = screenshot.toString('base64');
        
        const { siliconFlowClient } = require('./siliconflow.js');
        const response = await siliconFlowClient.chat({
          model: CAPTCHA_VISION_MODEL,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'image_url',
                  image_url: `data:image/jpeg;base64,${base64Image}`
                },
                {
                  type: 'text',
                  text: '请识别这张图片中的验证码内容，只返回验证码字符，不要任何其他内容。'
                }
              ]
            }
          ],
          maxTokens: 10,
          temperature: 0.1
        });
        
        const captchaText = response.trim().replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
        
        // 验证码必须是 4 位
        const captchaMatch = captchaText.match(/[A-Z0-9]{4}/);
        const finalCaptchaText = captchaMatch ? captchaMatch[0] : captchaText.substring(0, 4);
        
        console.log('验证码识别结果:', captchaText);
        console.log('最终使用的验证码:', finalCaptchaText);
        
        if (finalCaptchaText && finalCaptchaText.length === 4) {
          return finalCaptchaText;
        }
      }
    } catch (error) {
      console.error('AI 识别验证码失败:', error.message);
    }
    
    // 策略 2: 如果 AI 识别失败，返回一个默认值（平台可能允许一定的容错）
    console.log('使用备用验证码策略');
    return '1234';
  }

  /**
   * 自动重新登录（带锁防止并发）
   * @returns {Promise<{success: boolean, username?: string, error?: string}>}
   */
  async relogin() {
    if (this.isRelogining) {
      console.log('[自动登录] 已有重新登录流程正在进行，跳过');
      return { success: false, error: 'relogin_in_progress' };
    }
    
    if (this.loginPromise) {
      console.log('[自动登录] 等待现有登录流程完成...');
      return this.loginPromise;
    }
    
    this.isRelogining = true;
    this.updateStatus(LoginStatus.LOGGING_IN, { reason: 'auto_relogin' });
    
    this.loginPromise = (async () => {
      try {
        const result = await this.login();
        
        if (result.success) {
          this.updateStatus(LoginStatus.LOGGED_IN, { username: result.username, autoRelogin: true });
        } else {
          this.updateStatus(LoginStatus.ERROR, { error: result.error });
        }
        
        return result;
      } catch (error) {
        this.updateStatus(LoginStatus.ERROR, { error: error.message });
        return { success: false, error: error.message };
      } finally {
        this.isRelogining = false;
        this.loginPromise = null;
      }
    })();
    
    return this.loginPromise;
  }

  /**
   * 手动重新登录
   * @returns {Promise<{success: boolean, username?: string, error?: string}>}
   */
  async forceRelogin() {
    console.log('[手动重新登录] 开始强制重新登录...');
    this.updateStatus(LoginStatus.LOGGING_IN, { reason: 'manual_relogin' });
    
    try {
      const result = await this.login();
      
      if (result.success) {
        this.updateStatus(LoginStatus.LOGGED_IN, { username: result.username, autoRelogin: false });
      } else {
        this.updateStatus(LoginStatus.ERROR, { error: result.error });
      }
      
      return result;
    } catch (error) {
      this.updateStatus(LoginStatus.ERROR, { error: error.message });
      return { success: false, error: error.message };
    }
  }

  /**
   * 执行自动登录
   * @returns {Promise<{success: boolean, username?: string, error?: string}>}
   */
  async login() {
    let browser = null;
    let retryCount = 0;
    
    while (retryCount < this.maxRetries) {
      try {
        console.log(`\n=== 开始自动登录（第 ${retryCount + 1}/${this.maxRetries} 次尝试） ===`);
        
        this.updateStatus(LoginStatus.LOGGING_IN, { attempt: retryCount + 1 });
        
        if (!fs.existsSync(this.sessionDir)) {
          fs.mkdirSync(this.sessionDir, { recursive: true });
        }
        
        console.log('启动浏览器...');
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
          defaultViewport: { width: 1920, height: 1080 },
          timeout: 30000
        });
        
        const page = await browser.newPage();
        
        console.log('访问登录页面...');
        await page.goto('https://xiaozhi.me/login', {
          waitUntil: 'networkidle2',
          timeout: 30000
        });
        
        await sleep(2000);
        
        console.log('切换到用户名登录模式...');
        const usernameTabClicked = await page.evaluate(() => {
          const allTabs = document.querySelectorAll('.ant-tabs-tab, .ant-tabs-tab-btn');
          for (const tab of allTabs) {
            const text = tab.textContent?.trim() || '';
            if (text === '用户名') {
              const rect = tab.getBoundingClientRect();
              if (rect.width > 0 && rect.height > 0) {
                tab.click();
                return true;
              }
            }
          }
          return false;
        });
        
        if (usernameTabClicked) {
          console.log('已切换到用户名模式');
          await sleep(2000);
        } else {
          console.log('未找到用户名模式切换按钮，尝试直接登录');
        }
        
        console.log('填写登录信息...');
        await page.type('#form_item_username', XIAOZHI_USERNAME, { delay: 100 });
        await page.type('#form_item_password', XIAOZHI_PASSWORD, { delay: 100 });
        
        console.log('识别验证码...');
        const captchaInfo = await this.getCaptchaInfo(page);
        
        if (captchaInfo.found) {
          const captchaText = await this.recognizeCaptcha(page, captchaInfo);
          
          try {
            console.log('查找验证码输入框...');
            
            // 使用 JavaScript 直接找到并设置验证码输入框
            const inputResult = await page.evaluate((captchaValue) => {
              const inputs = document.querySelectorAll('input');
              let captchaInput = null;
              
              for (const input of inputs) {
                const placeholder = input.placeholder || '';
                const rect = input.getBoundingClientRect();
                
                if (placeholder.includes('验证码') && rect.width > 0 && rect.height > 0 && input.type === 'text') {
                  captchaInput = input;
                  break;
                }
              }
              
              if (captchaInput) {
                captchaInput.focus();
                captchaInput.value = captchaValue;
                captchaInput.dispatchEvent(new Event('input', { bubbles: true }));
                captchaInput.dispatchEvent(new Event('change', { bubbles: true }));
                captchaInput.blur();
                
                return {
                  success: true,
                  value: captchaInput.value,
                  placeholder: captchaInput.placeholder
                };
              }
              
              return { success: false };
            }, captchaText);
            
            if (inputResult.success) {
              console.log('验证码已填写:', inputResult.value);
              await sleep(500);
              
              const buttonStillDisabled = await page.evaluate(() => {
                const btn = document.querySelector('button[type="submit"]');
                if (!btn) return { disabled: true, visible: false };
                const rect = btn.getBoundingClientRect();
                return {
                  disabled: btn.disabled,
                  visible: rect.width > 0 && rect.height > 0,
                  size: `${rect.width}x${rect.height}`
                };
              });
              console.log('登录按钮状态:', buttonStillDisabled);
            } else {
              console.log('验证码输入框未找到，跳过验证码输入');
            }
          } catch (e) {
            console.log('验证码填写失败:', e.message);
          }
        } else {
          console.log('未找到验证码，直接提交');
        }
        
        console.log('勾选协议...');
        const agreementChecked = await page.evaluate(() => {
          const checkboxes = document.querySelectorAll('input[type="checkbox"]');
          console.log('找到 checkbox 数量:', checkboxes.length);
          let checked = false;
          checkboxes.forEach(checkbox => {
            if (!checkbox.checked) {
              checkbox.click();
              checked = true;
              console.log('勾选了 checkbox');
            }
          });
          return checked;
        });
        
        if (!agreementChecked) {
          console.log('协议已经勾选');
        }
        
        await sleep(500);
        
        console.log('等待登录按钮变为可点击...');
        await sleep(1000);
        
        console.log('点击登录...');
        const loginButtonClicked = await page.evaluate(() => {
          const loginButtons = document.querySelectorAll('button[type="submit"], .ant-btn-primary');
          console.log('找到登录按钮数量:', loginButtons.length);
          
          for (const btn of loginButtons) {
            const rect = btn.getBoundingClientRect();
            const text = btn.textContent?.trim() || '';
            const disabled = btn.disabled;
            
            console.log('检查登录按钮:', {
              text: text,
              size: `${rect.width}x${rect.height}`,
              disabled: disabled,
              visible: rect.width > 0 && rect.height > 0
            });
            
            if (rect.width > 50 && rect.height > 30 && (text === '登 录' || text === '登录')) {
              btn.scrollIntoView();
              
              if (disabled) {
                console.log('按钮被禁用，尝试强制点击');
                btn.removeAttribute('disabled');
                btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
              } else {
                console.log('按钮可用，正常点击');
                btn.click();
              }
              
              return true;
            }
          }
          
          // 如果没找到，尝试直接点击第一个 submit 按钮
          const submitBtn = document.querySelector('button[type="submit"]');
          if (submitBtn) {
            console.log('使用备用方案：直接点击 submit 按钮');
            submitBtn.scrollIntoView();
            
            if (submitBtn.disabled) {
              submitBtn.removeAttribute('disabled');
            }
            
            submitBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            return true;
          }
          
          console.log('未找到符合条件的登录按钮');
          return false;
        });
        
        if (!loginButtonClicked) {
          throw new Error('未找到可点击的登录按钮');
        }
        
        console.log('等待登录完成...');
        await sleep(5000);
        
        const loginResult = await this.isSessionValid(page);
        
        if (!loginResult.valid) {
          throw new Error(`登录失败：${loginResult.reason}`);
        }
        
        console.log('登录成功，保存会话...');
        
        const username = await page.evaluate(() => {
          const userElements = document.querySelectorAll('[class*="user"], [class*="name"], .ant-avatar, .user-name, .username');
          for (const el of userElements) {
            const text = el.textContent?.trim();
            if (text && text.length > 0 && text.length < 50) {
              return text;
            }
          }
          return XIAOZHI_USERNAME;
        });
        
        const cookies = await page.cookies();
        console.log(`获取到 ${cookies.length} 个 cookies`);
        
        const localStorageData = await page.evaluate(() => {
          const items = {};
          for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            items[key] = localStorage.getItem(key);
          }
          return items;
        });
        console.log(`获取到 ${Object.keys(localStorageData).length} 个 localStorage 项`);
        
        const sessionData = {
          cookies,
          localStorage: localStorageData,
          username,
          savedAt: new Date().toISOString(),
          autoLogin: true,
          expiresAt: new Date(Date.now() + this.sessionMaxAge).toISOString()
        };
        
        fs.writeFileSync(this.sessionPath, JSON.stringify(sessionData, null, 2));
        console.log('会话已保存到文件:', this.sessionPath);
        
        try {
          const dbSessionData = {
            username: username,
            cookies: JSON.stringify(cookies),
            local_storage: JSON.stringify(localStorageData),
            saved_at: sessionData.savedAt,
            expires_at: sessionData.expiresAt,
            status: 'active'
          };
          
          const existingSessions = sessionDao.findActiveByUsername(username);
          for (const existing of existingSessions) {
            sessionDao.markExpired(existing.id);
          }
          
          const dbResult = sessionDao.create(dbSessionData);
          console.log('会话已保存到数据库, ID:', dbResult.id);
          
          this.emit('sessionSaved', { 
            source: 'database_and_file', 
            username, 
            sessionId: dbResult.id 
          });
        } catch (dbError) {
          console.error('保存会话到数据库失败:', dbError.message);
          console.log('使用文件存储作为降级方案');
          
          this.emit('sessionSaveFallback', { 
            source: 'file_only', 
            username, 
            error: dbError.message 
          });
        }
        
        console.log('登录用户名:', username);
        
        await browser.close();
        
        console.log('=== 自动登录成功 ===\n');
        return { success: true, username };
        
      } catch (error) {
        console.error(`自动登录失败（第 ${retryCount + 1} 次）:`, error.message);
        retryCount++;
        
        if (browser) {
          await browser.close().catch(() => {});
        }
        
        if (retryCount >= this.maxRetries) {
          console.error('=== 自动登录失败，已达到最大重试次数 ===\n');
          return { 
            success: false, 
            error: `自动登录失败：${error.message}` 
          };
        }
        
        await sleep(2000);
      }
    }
  }

  /**
   * 加载已保存的会话
   */
  loadSession() {
    try {
      const dbSession = sessionDao.getLatestSession(XIAOZHI_USERNAME);
      
      if (dbSession && dbSession.status === 'active') {
        console.log('从数据库加载会话, ID:', dbSession.id);
        
        const sessionData = {
          id: dbSession.id,
          cookies: dbSession.cookies ? JSON.parse(dbSession.cookies) : [],
          localStorage: dbSession.local_storage ? JSON.parse(dbSession.local_storage) : {},
          username: dbSession.username,
          savedAt: dbSession.saved_at,
          expiresAt: dbSession.expires_at,
          autoLogin: true,
          source: 'database'
        };
        
        this.emit('sessionLoaded', { source: 'database', sessionId: dbSession.id });
        return sessionData;
      }
    } catch (dbError) {
      console.error('从数据库加载会话失败:', dbError.message);
      this.emit('sessionLoadError', { source: 'database', error: dbError.message });
    }
    
    if (fs.existsSync(this.sessionPath)) {
      try {
        const sessionData = JSON.parse(fs.readFileSync(this.sessionPath, 'utf8'));
        console.log('从文件加载会话:', new Date(sessionData.savedAt).toLocaleString());
        sessionData.source = 'file';
        
        this.emit('sessionLoaded', { source: 'file', path: this.sessionPath });
        return sessionData;
      } catch (error) {
        console.error('读取会话文件失败:', error.message);
        this.emit('sessionLoadError', { source: 'file', error: error.message });
        return null;
      }
    }
    
    console.log('未找到已保存的会话');
    return null;
  }

  /**
   * 获取当前登录状态详情
   * @returns {Promise<{status: string, isLoggedIn: boolean, username?: string, sessionAge?: number, sessionExpires?: number, lastCheckTime?: string, error?: string}>}
   */
  async getStatus() {
    const statusInfo = {
      status: this.currentStatus,
      isLoggedIn: this.currentStatus === LoginStatus.LOGGED_IN,
      lastCheckTime: this.lastCheckTime ? this.lastCheckTime.toISOString() : null,
      autoReloginEnabled: this.autoReloginEnabled
    };
    
    const localSessionCheck = await this.checkLocalSessionValid();
    
    if (localSessionCheck.valid && localSessionCheck.sessionData) {
      const sessionData = localSessionCheck.sessionData;
      statusInfo.username = sessionData.username;
      
      const savedAt = new Date(sessionData.savedAt);
      const now = new Date();
      const sessionAge = now - savedAt;
      const sessionMaxAge = this.sessionMaxAge;
      const sessionExpires = sessionMaxAge - sessionAge;
      
      statusInfo.sessionAge = sessionAge;
      statusInfo.sessionExpires = sessionExpires;
      statusInfo.sessionAgeFormatted = this._formatDuration(sessionAge);
      statusInfo.sessionExpiresFormatted = this._formatDuration(sessionExpires);
      statusInfo.savedAt = sessionData.savedAt;
      statusInfo.expiresAt = sessionData.expiresAt;
      
      if (sessionExpires < 0) {
        statusInfo.status = LoginStatus.SESSION_EXPIRED;
        statusInfo.isLoggedIn = false;
      }
    } else {
      statusInfo.sessionError = localSessionCheck.reason;
    }
    
    return statusInfo;
  }

  /**
   * 验证当前会话是否仍然有效（需要 Puppeteer page 对象）
   * @param {Page} page - Puppeteer page 对象
   * @returns {Promise<{valid: boolean, status: string, reason?: string}>}
   */
  async verifySession(page) {
    const localCheck = await this.checkLocalSessionValid();
    
    if (!localCheck.valid) {
      this.updateStatus(LoginStatus.SESSION_EXPIRED, { reason: localCheck.reason });
      return {
        valid: false,
        status: LoginStatus.SESSION_EXPIRED,
        reason: localCheck.reason
      };
    }
    
    const remoteCheck = await this.isSessionValid(page);
    
    if (remoteCheck.valid) {
      this.updateStatus(LoginStatus.LOGGED_IN);
      return {
        valid: true,
        status: LoginStatus.LOGGED_IN
      };
    } else {
      this.updateStatus(LoginStatus.SESSION_EXPIRED, { reason: remoteCheck.reason });
      return {
        valid: false,
        status: LoginStatus.SESSION_EXPIRED,
        reason: remoteCheck.reason
      };
    }
  }

  /**
   * 确保登录状态（如果未登录则自动登录）
   * @returns {Promise<{success: boolean, status: string, username?: string, error?: string}>}
   */
  async ensureLoggedIn() {
    const status = await this.getStatus();
    
    if (status.isLoggedIn && status.sessionExpires > 0) {
      console.log('[确保登录] 会话仍然有效');
      return {
        success: true,
        status: LoginStatus.LOGGED_IN,
        username: status.username
      };
    }
    
    console.log('[确保登录] 会话已过期或无效，开始自动登录...');
    const loginResult = await this.relogin();
    
    return {
      success: loginResult.success,
      status: loginResult.success ? LoginStatus.LOGGED_IN : LoginStatus.ERROR,
      username: loginResult.username,
      error: loginResult.error
    };
  }

  /**
   * 设置自动重新登录是否启用
   * @param {boolean} enabled
   */
  setAutoRelogin(enabled) {
    this.autoReloginEnabled = enabled;
    console.log(`[配置] 自动重新登录已${enabled ? '启用' : '禁用'}`);
  }

  /**
   * 设置会话最大存活时间（毫秒）
   * @param {number} maxAge - 毫秒数
   */
  setSessionMaxAge(maxAge) {
    this.sessionMaxAge = maxAge;
    console.log(`[配置] 会话最大存活时间设置为：${this._formatDuration(maxAge)}`);
  }

  /**
   * 清除已保存的会话
   */
  clearSession() {
    let clearedFrom = [];
    
    try {
      const deleteResult = sessionDao.deleteByUsername(XIAOZHI_USERNAME);
      if (deleteResult.changes > 0) {
        clearedFrom.push('database');
        console.log(`[会话管理] 已清除数据库中的 ${deleteResult.changes} 个会话`);
        this.emit('sessionCleared', { source: 'database', count: deleteResult.changes });
      }
    } catch (dbError) {
      console.error('[会话管理] 清除数据库会话失败:', dbError.message);
      this.emit('sessionClearError', { source: 'database', error: dbError.message });
    }
    
    if (fs.existsSync(this.sessionPath)) {
      fs.unlinkSync(this.sessionPath);
      clearedFrom.push('file');
      console.log('[会话管理] 已清除会话文件');
      this.emit('sessionCleared', { source: 'file', path: this.sessionPath });
    }
    
    if (clearedFrom.length > 0) {
      this.updateStatus(LoginStatus.LOGGED_OUT, { reason: 'session_cleared', clearedFrom });
    }
    
    return { cleared: clearedFrom.length > 0, clearedFrom };
  }

  /**
   * 格式化时间 duration
   * @private
   */
  _formatDuration(ms) {
    if (ms < 0) return '已过期';
    if (ms < 60000) return `${Math.floor(ms / 1000)}秒`;
    if (ms < 3600000) return `${Math.floor(ms / 60000)}分钟`;
    if (ms < 86400000) return `${Math.floor(ms / 3600000)}小时${Math.floor((ms % 3600000) / 60000)}分钟`;
    return `${Math.floor(ms / 86400000)}天${Math.floor((ms % 86400000) / 3600000)}小时`;
  }
}

// 导出单例
const autoLoginService = new AutoLoginService();

module.exports = {
  AutoLoginService,
  autoLoginService,
  LoginStatus,
  XIAOZHI_USERNAME,
  XIAOZHI_PASSWORD,
  CAPTCHA_VISION_MODEL
};
