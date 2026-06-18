const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
require('dotenv').config();

const sessionDao = require('./database/session-dao');
const { logger, OperationType } = require('./logger');

const CAPTCHA_VISION_MODEL = process.env.CAPTCHA_VISION_MODEL || 'Qwen/Qwen3-VL-8B-Instruct';

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

const AccountStatus = {
  LOGGED_IN: 'logged_in',
  LOGGED_OUT: 'logged_out',
  SESSION_EXPIRED: 'session_expired',
  LOGGING_IN: 'logging_in',
  ERROR: 'error',
  OFFLINE: 'offline'
};

function parseAccounts() {
  if (process.env.XIAOZHI_ACCOUNTS) {
    try {
      const accounts = JSON.parse(process.env.XIAOZHI_ACCOUNTS);
      if (Array.isArray(accounts) && accounts.length > 0) {
        return accounts;
      }
    } catch (e) {
      console.error('解析 XIAOZHI_ACCOUNTS 失败:', e.message);
    }
  }

  if (process.env.XIAOZHI_USERNAME && process.env.XIAOZHI_PASSWORD) {
    return [{ username: process.env.XIAOZHI_USERNAME, password: process.env.XIAOZHI_PASSWORD }];
  }

  return [];
}

class AccountLoginInstance {
  constructor(username, password, multiManager) {
    this.username = username;
    this.password = password;
    this.multiManager = multiManager;
    this.status = AccountStatus.LOGGED_OUT;
    this.lastCheckTime = null;
    this.lastLoginTime = null;
    this.lastError = null;
    this.sessionMaxAge = 24 * 60 * 60 * 1000;
    this.maxRetries = 3;
    this.isLoggingIn = false;
    this.loginPromise = null;
  }

  getSessionDir() {
    return path.join(__dirname, 'session', this.username);
  }

  getSessionPath() {
    return path.join(this.getSessionDir(), 'session.json');
  }

  updateStatus(status, data = {}) {
    const oldStatus = this.status;
    this.status = status;
    this.lastCheckTime = new Date();

    console.log(`[账户 ${this.username}] 状态: ${oldStatus} -> ${status}`, data);

    this.multiManager.emit('accountStatusChange', {
      username: this.username,
      oldStatus,
      newStatus: status,
      ...data
    });
  }

  async checkLocalSessionValid() {
    try {
      const dbSession = sessionDao.getLatestSession(this.username);

      if (dbSession && dbSession.status === 'active') {
        const savedAt = new Date(dbSession.saved_at);
        const now = new Date();
        const age = now - savedAt;

        if (age > this.sessionMaxAge) {
          sessionDao.markExpired(dbSession.id);
          return { valid: false, reason: 'session_expired', age, source: 'database' };
        }

        if (dbSession.expires_at) {
          const expiresAt = new Date(dbSession.expires_at);
          if (now > expiresAt) {
            sessionDao.markExpired(dbSession.id);
            return { valid: false, reason: 'session_expired', expiresAt: dbSession.expires_at, source: 'database' };
          }
        }

        const cookies = dbSession.cookies ? JSON.parse(dbSession.cookies) : [];
        if (!cookies || cookies.length === 0) {
          return { valid: false, reason: 'no_cookies', source: 'database' };
        }

        return {
          valid: true,
          sessionData: {
            id: dbSession.id,
            cookies,
            localStorage: dbSession.local_storage ? JSON.parse(dbSession.local_storage) : {},
            username: dbSession.username,
            savedAt: dbSession.saved_at,
            expiresAt: dbSession.expires_at,
            source: 'database'
          },
          source: 'database'
        };
      }
    } catch (dbError) {
      console.error(`[账户 ${this.username}] 检查数据库会话失败:`, dbError.message);
    }

    const sessionPath = this.getSessionPath();
    if (!fs.existsSync(sessionPath)) {
      return { valid: false, reason: 'no_session_file', source: 'file' };
    }

    try {
      const sessionData = JSON.parse(fs.readFileSync(sessionPath, 'utf8'));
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

  async getCaptchaInfo(page) {
    try {
      const captchaInfo = await page.evaluate(() => {
        const allImages = document.querySelectorAll('img');
        for (let i = 0; i < allImages.length; i++) {
          const img = allImages[i];
          const src = img.src || '';
          const rect = img.getBoundingClientRect();
          if (rect.width > 50 && rect.height > 20 && (src.startsWith('blob:') || src.includes('captcha') || src.includes('verify') || src.includes('code'))) {
            return {
              found: true,
              src,
              rect: { x: rect.left, y: rect.top, width: rect.width, height: rect.height }
            };
          }
        }
        return { found: false };
      });
      return captchaInfo;
    } catch (error) {
      return { found: false };
    }
  }

  async recognizeCaptcha(page, captchaInfo) {
    try {
      if (captchaInfo.found && captchaInfo.rect) {
        const rect = captchaInfo.rect;
        if (!rect.width || !rect.height || rect.width <= 0 || rect.height <= 0) {
          throw new Error('验证码区域尺寸无效');
        }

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
          messages: [{
            role: 'user',
            content: [
              { type: 'image_url', image_url: `data:image/jpeg;base64,${base64Image}` },
              { type: 'text', text: '请识别这张图片中的验证码内容，只返回验证码字符，不要任何其他内容。' }
            ]
          }],
          maxTokens: 10,
          temperature: 0.1
        });

        const captchaText = response.trim().replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
        const captchaMatch = captchaText.match(/[A-Z0-9]{4}/);
        const finalCaptchaText = captchaMatch ? captchaMatch[0] : captchaText.substring(0, 4);

        if (finalCaptchaText && finalCaptchaText.length === 4) {
          return finalCaptchaText;
        }
      }
    } catch (error) {
      console.error(`[账户 ${this.username}] AI识别验证码失败:`, error.message);
    }
    return '1234';
  }

  async login() {
    if (this.isLoggingIn && this.loginPromise) {
      console.log(`[账户 ${this.username}] 已有登录流程进行中，等待完成...`);
      return this.loginPromise;
    }

    this.isLoggingIn = true;
    this.updateStatus(AccountStatus.LOGGING_IN);

    this.loginPromise = this._doLogin();

    try {
      const result = await this.loginPromise;
      return result;
    } finally {
      this.isLoggingIn = false;
      this.loginPromise = null;
    }
  }

  async _doLogin() {
    let browser = null;
    let retryCount = 0;

    while (retryCount < this.maxRetries) {
      try {
        console.log(`\n=== 账户 ${this.username} 开始登录（第 ${retryCount + 1}/${this.maxRetries} 次） ===`);

        const sessionDir = this.getSessionDir();
        if (!fs.existsSync(sessionDir)) {
          fs.mkdirSync(sessionDir, { recursive: true });
        }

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

        await page.goto('https://xiaozhi.me/login', {
          waitUntil: 'networkidle2',
          timeout: 30000
        });

        await sleep(2000);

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
          console.log(`[账户 ${this.username}] 已切换到用户名模式`);
          await sleep(2000);
        }

        await page.type('#form_item_username', this.username, { delay: 100 });
        await page.type('#form_item_password', this.password, { delay: 100 });

        const captchaInfo = await this.getCaptchaInfo(page);
        if (captchaInfo.found) {
          const captchaText = await this.recognizeCaptcha(page, captchaInfo);
          try {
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
                return { success: true, value: captchaInput.value };
              }
              return { success: false };
            }, captchaText);

            if (inputResult.success) {
              console.log(`[账户 ${this.username}] 验证码已填写:`, inputResult.value);
              await sleep(500);
            }
          } catch (e) {
            console.log(`[账户 ${this.username}] 验证码填写失败:`, e.message);
          }
        }

        const agreementChecked = await page.evaluate(() => {
          const checkboxes = document.querySelectorAll('input[type="checkbox"]');
          let checked = false;
          checkboxes.forEach(checkbox => {
            if (!checkbox.checked) {
              checkbox.click();
              checked = true;
            }
          });
          return checked;
        });

        await sleep(500);
        await sleep(1000);

        const loginButtonClicked = await page.evaluate(() => {
          const loginButtons = document.querySelectorAll('button[type="submit"], .ant-btn-primary');
          for (const btn of loginButtons) {
            const rect = btn.getBoundingClientRect();
            const text = btn.textContent?.trim() || '';
            if (rect.width > 50 && rect.height > 30 && (text === '登 录' || text === '登录')) {
              btn.scrollIntoView();
              if (btn.disabled) {
                btn.removeAttribute('disabled');
                btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
              } else {
                btn.click();
              }
              return true;
            }
          }
          const submitBtn = document.querySelector('button[type="submit"]');
          if (submitBtn) {
            submitBtn.scrollIntoView();
            if (submitBtn.disabled) submitBtn.removeAttribute('disabled');
            submitBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            return true;
          }
          return false;
        });

        if (!loginButtonClicked) {
          throw new Error('未找到可点击的登录按钮');
        }

        await sleep(5000);

        const loginResult = await this.isSessionValid(page);
        if (!loginResult.valid) {
          throw new Error(`登录失败：${loginResult.reason}`);
        }

        const username = await page.evaluate(() => {
          const userElements = document.querySelectorAll('[class*="user"], [class*="name"], .ant-avatar, .user-name, .username');
          for (const el of userElements) {
            const text = el.textContent?.trim();
            if (text && text.length > 0 && text.length < 50) {
              return text;
            }
          }
          return null;
        });

        const cookies = await page.cookies();
        const localStorageData = await page.evaluate(() => {
          const items = {};
          for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            items[key] = localStorage.getItem(key);
          }
          return items;
        });

        const sessionData = {
          cookies,
          localStorage: localStorageData,
          username: username || this.username,
          savedAt: new Date().toISOString(),
          autoLogin: true,
          expiresAt: new Date(Date.now() + this.sessionMaxAge).toISOString()
        };

        fs.writeFileSync(this.getSessionPath(), JSON.stringify(sessionData, null, 2));

        try {
          const dbSessionData = {
            username: username || this.username,
            cookies: JSON.stringify(cookies),
            local_storage: JSON.stringify(localStorageData),
            saved_at: sessionData.savedAt,
            expires_at: sessionData.expiresAt,
            status: 'active'
          };

          const existingSessions = sessionDao.findActiveByUsername(username || this.username);
          for (const existing of existingSessions) {
            sessionDao.markExpired(existing.id);
          }

          sessionDao.create(dbSessionData);
        } catch (dbError) {
          console.error(`[账户 ${this.username}] 保存会话到数据库失败:`, dbError.message);
        }

        await browser.close();

        this.lastLoginTime = new Date().toISOString();
        this.lastError = null;
        this.updateStatus(AccountStatus.LOGGED_IN, { username: username || this.username });

        logger.audit(OperationType.LOGIN, this.username, {
          success: true,
          multiAccount: true
        });

        console.log(`=== 账户 ${this.username} 登录成功 ===\n`);
        return { success: true, username: username || this.username };

      } catch (error) {
        retryCount++;
        this.lastError = error.message;
        console.error(`[账户 ${this.username}] 登录失败（第 ${retryCount} 次）:`, error.message);

        if (browser) {
          await browser.close().catch(() => {});
        }

        if (retryCount >= this.maxRetries) {
          this.updateStatus(AccountStatus.ERROR, { error: error.message });
          logger.error(`账户 ${this.username} 登录失败`, { error: error.message, multiAccount: true });
          return { success: false, error: error.message };
        }

        await sleep(2000);
      }
    }
  }

  async logout() {
    try {
      const deleteResult = sessionDao.deleteByUsername(this.username);

      const sessionPath = this.getSessionPath();
      if (fs.existsSync(sessionPath)) {
        fs.unlinkSync(sessionPath);
      }

      this.updateStatus(AccountStatus.LOGGED_OUT, { reason: 'manual_logout' });

      logger.audit(OperationType.LOGOUT, this.username, {
        success: true,
        multiAccount: true
      });

      return { success: true, deletedSessions: deleteResult.changes };
    } catch (error) {
      this.lastError = error.message;
      return { success: false, error: error.message };
    }
  }

  async getStatus() {
    const statusInfo = {
      username: this.username,
      status: this.status,
      isLoggedIn: this.status === AccountStatus.LOGGED_IN,
      isLoggingIn: this.isLoggingIn,
      lastCheckTime: this.lastCheckTime ? this.lastCheckTime.toISOString() : null,
      lastLoginTime: this.lastLoginTime,
      lastError: this.lastError
    };

    const localSessionCheck = await this.checkLocalSessionValid();
    if (localSessionCheck.valid && localSessionCheck.sessionData) {
      const sessionData = localSessionCheck.sessionData;
      const savedAt = new Date(sessionData.savedAt);
      const now = new Date();
      const sessionAge = now - savedAt;
      const sessionExpires = this.sessionMaxAge - sessionAge;

      statusInfo.sessionAge = sessionAge;
      statusInfo.sessionExpires = sessionExpires;
      statusInfo.sessionAgeFormatted = this._formatDuration(sessionAge);
      statusInfo.sessionExpiresFormatted = this._formatDuration(sessionExpires);
      statusInfo.savedAt = sessionData.savedAt;
      statusInfo.expiresAt = sessionData.expiresAt;

      if (sessionExpires < 0 && this.status !== AccountStatus.LOGGING_IN) {
        statusInfo.status = AccountStatus.SESSION_EXPIRED;
        statusInfo.isLoggedIn = false;
        this.updateStatus(AccountStatus.SESSION_EXPIRED, { reason: 'session_expired' });
      }
    } else {
      statusInfo.sessionError = localSessionCheck.reason;
      if (this.status === AccountStatus.LOGGED_IN) {
        statusInfo.status = AccountStatus.SESSION_EXPIRED;
        statusInfo.isLoggedIn = false;
        this.updateStatus(AccountStatus.SESSION_EXPIRED, { reason: localSessionCheck.reason });
      }
    }

    return statusInfo;
  }

  _formatDuration(ms) {
    if (ms < 0) return '已过期';
    if (ms < 60000) return `${Math.floor(ms / 1000)}秒`;
    if (ms < 3600000) return `${Math.floor(ms / 60000)}分钟`;
    if (ms < 86400000) return `${Math.floor(ms / 3600000)}小时${Math.floor((ms % 3600000) / 60000)}分钟`;
    return `${Math.floor(ms / 86400000)}天${Math.floor((ms % 86400000) / 3600000)}小时`;
  }
}

class MultiAccountLoginManager extends EventEmitter {
  constructor() {
    super();
    this.accounts = new Map();
    this._initAccounts();
  }

  _initAccounts() {
    const accountConfigs = parseAccounts();
    console.log(`[多账户管理] 初始化 ${accountConfigs.length} 个账户`);

    for (const config of accountConfigs) {
      const instance = new AccountLoginInstance(config.username, config.password, this);
      this.accounts.set(config.username, instance);
      console.log(`[多账户管理] 注册账户: ${config.username}`);
    }
  }

  getAccountList() {
    const list = [];
    for (const [username, instance] of this.accounts) {
      list.push({
        username,
        status: instance.status,
        isLoggedIn: instance.status === AccountStatus.LOGGED_IN,
        isLoggingIn: instance.isLoggingIn,
        lastLoginTime: instance.lastLoginTime,
        lastError: instance.lastError,
        lastCheckTime: instance.lastCheckTime ? instance.lastCheckTime.toISOString() : null
      });
    }
    return list;
  }

  async getAllAccountStatuses() {
    const statuses = [];
    for (const [username, instance] of this.accounts) {
      const status = await instance.getStatus();
      statuses.push(status);
    }
    return statuses;
  }

  getAccount(username) {
    return this.accounts.get(username);
  }

  async loginAccount(username) {
    const instance = this.accounts.get(username);
    if (!instance) {
      return { success: false, error: `账户 ${username} 不存在` };
    }
    return instance.login();
  }

  async loginAll() {
    const results = [];
    const loginPromises = [];

    for (const [username, instance] of this.accounts) {
      loginPromises.push(
        instance.login().then(result => {
          results.push({ username, ...result });
          this.emit('accountLoginComplete', { username, success: result.success, error: result.error });
        }).catch(error => {
          results.push({ username, success: false, error: error.message });
          this.emit('accountLoginComplete', { username, success: false, error: error.message });
        })
      );
    }

    await Promise.allSettled(loginPromises);

    const successCount = results.filter(r => r.success).length;
    const failCount = results.filter(r => !r.success).length;

    logger.info('多账户批量登录完成', {
      total: results.length,
      success: successCount,
      failed: failCount
    });

    return {
      success: failCount === 0,
      total: results.length,
      successCount,
      failCount,
      results
    };
  }

  async logoutAccount(username) {
    const instance = this.accounts.get(username);
    if (!instance) {
      return { success: false, error: `账户 ${username} 不存在` };
    }
    return instance.logout();
  }

  async logoutAll() {
    const results = [];
    for (const [username, instance] of this.accounts) {
      const result = await instance.logout();
      results.push({ username, ...result });
    }
    return { success: true, results };
  }

  async reloginAccount(username) {
    const instance = this.accounts.get(username);
    if (!instance) {
      return { success: false, error: `账户 ${username} 不存在` };
    }
    await instance.logout();
    return instance.login();
  }

  getLoggedInAccounts() {
    const loggedIn = [];
    for (const [username, instance] of this.accounts) {
      if (instance.status === AccountStatus.LOGGED_IN) {
        loggedIn.push(username);
      }
    }
    return loggedIn;
  }

  getPrimaryAccount() {
    const firstKey = this.accounts.keys().next().value;
    return firstKey || null;
  }
}

const multiAccountManager = new MultiAccountLoginManager();

module.exports = {
  MultiAccountLoginManager,
  multiAccountManager,
  AccountStatus,
  AccountLoginInstance,
  parseAccounts
};
