const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { logger, OperationType } = require('./logger');

const SESSION_DIR = path.join(__dirname, 'session');
const SESSION_FILE = path.join(SESSION_DIR, 'session.json');
const SESSION_ENCRYPTION_KEY = process.env.SESSION_ENCRYPTION_KEY || 'change-this-key-in-production';
const SESSION_MAX_AGE = parseInt(process.env.SESSION_MAX_AGE) || (24 * 60 * 60 * 1000);

class SessionManager {
  constructor() {
    this.sessionDir = SESSION_DIR;
    this.sessionFile = SESSION_FILE;
    this.encryptionKey = SESSION_ENCRYPTION_KEY;
    this.sessionMaxAge = SESSION_MAX_AGE;
    
    this.ensureSessionDir();
    logger.info('会话管理器初始化完成');
  }

  ensureSessionDir() {
    if (!fs.existsSync(this.sessionDir)) {
      fs.mkdirSync(this.sessionDir, { recursive: true });
    }
  }

  createSession(userData, options = {}) {
    const sessionId = this.generateSessionId();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.sessionMaxAge);

    const sessionData = {
      sessionId,
      userId: userData.userId || userData.username,
      username: userData.username,
      data: userData,
      createdAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
      lastAccessedAt: now.toISOString(),
      ipAddress: options.ipAddress,
      userAgent: options.userAgent,
      encrypted: options.encrypt !== false
    };

    try {
      if (sessionData.encrypted) {
        const encryptedSession = this.encryptSession(sessionData);
        fs.writeFileSync(this.sessionFile, JSON.stringify(encryptedSession, null, 2));
      } else {
        fs.writeFileSync(this.sessionFile, JSON.stringify(sessionData, null, 2));
      }

      logger.logSessionEvent('create', sessionData.userId, sessionId, {
        expiresAt,
        encrypted: sessionData.encrypted
      });

      return {
        success: true,
        sessionId,
        expiresAt
      };
    } catch (error) {
      logger.error('创建会话失败', {
        error: error.message,
        username: userData.username
      });
      return {
        success: false,
        error: error.message
      };
    }
  }

  getSession() {
    if (!fs.existsSync(this.sessionFile)) {
      return {
        success: false,
        error: '会话不存在'
      };
    }

    try {
      const fileContent = fs.readFileSync(this.sessionFile, 'utf8');
      let sessionData = JSON.parse(fileContent);

      if (sessionData.encrypted) {
        sessionData = this.decryptSession(sessionData);
      }

      const now = new Date();
      const expiresAt = new Date(sessionData.expiresAt);

      if (now > expiresAt) {
        logger.warn('会话已过期', {
          sessionId: sessionData.sessionId,
          username: sessionData.username
        });
        this.destroySession();
        return {
          success: false,
          error: '会话已过期'
        };
      }

      sessionData.lastAccessedAt = now.toISOString();
      
      if (sessionData.encrypted) {
        const encryptedSession = this.encryptSession(sessionData);
        fs.writeFileSync(this.sessionFile, JSON.stringify(encryptedSession, null, 2));
      } else {
        fs.writeFileSync(this.sessionFile, JSON.stringify(sessionData, null, 2));
      }

      return {
        success: true,
        session: sessionData
      };
    } catch (error) {
      logger.error('读取会话失败', { error: error.message });
      return {
        success: false,
        error: error.message
      };
    }
  }

  updateSession(updates) {
    const currentSession = this.getSession();
    
    if (!currentSession.success) {
      return currentSession;
    }

    const sessionData = currentSession.session;
    const updatedSession = {
      ...sessionData,
      ...updates,
      lastAccessedAt: new Date().toISOString()
    };

    try {
      if (sessionData.encrypted) {
        const encryptedSession = this.encryptSession(updatedSession);
        fs.writeFileSync(this.sessionFile, JSON.stringify(encryptedSession, null, 2));
      } else {
        fs.writeFileSync(this.sessionFile, JSON.stringify(updatedSession, null, 2));
      }

      return {
        success: true,
        session: updatedSession
      };
    } catch (error) {
      logger.error('更新会话失败', { error: error.message });
      return {
        success: false,
        error: error.message
      };
    }
  }

  destroySession() {
    if (!fs.existsSync(this.sessionFile)) {
      return { success: true };
    }
    
    try {
      const fileContent = fs.readFileSync(this.sessionFile, 'utf8');
      let sessionData = JSON.parse(fileContent);
      
      if (sessionData.encrypted) {
        try {
          sessionData = this.decryptSession(sessionData);
        } catch (decryptError) {
          logger.warn('解密会话失败，直接删除文件', { error: decryptError.message });
        }
      }
      
      if (sessionData && sessionData.userId && sessionData.sessionId) {
        logger.logSessionEvent('destroy', sessionData.userId, sessionData.sessionId, {
          reason: 'manual_logout'
        });
      }
    } catch (error) {
      logger.warn('读取会话文件失败，直接删除', { error: error.message });
    }
    
    try {
      fs.unlinkSync(this.sessionFile);
      logger.info('会话已销毁');
      return { success: true };
    } catch (unlinkError) {
      logger.error('删除会话文件失败', { error: unlinkError.message });
      return { success: false, error: unlinkError.message };
    }
  }

  refreshSession() {
    const currentSession = this.getSession();
    
    if (!currentSession.success) {
      return currentSession;
    }

    const now = new Date();
    const newExpiresAt = new Date(now.getTime() + this.sessionMaxAge);

    return this.updateSession({
      expiresAt: newExpiresAt.toISOString(),
      lastAccessedAt: now.toISOString()
    });
  }

  isSessionValid() {
    const session = this.getSession();
    return session.success;
  }

  getSessionInfo() {
    const session = this.getSession();
    
    if (!session.success) {
      return {
        valid: false,
        error: session.error
      };
    }

    const now = new Date();
    const expiresAt = new Date(session.session.expiresAt);
    const sessionAge = now - new Date(session.session.createdAt);
    const timeRemaining = expiresAt - now;

    return {
      valid: true,
      sessionId: session.session.sessionId,
      username: session.session.username,
      userId: session.session.userId,
      createdAt: session.session.createdAt,
      expiresAt: session.session.expiresAt,
      lastAccessedAt: session.session.lastAccessedAt,
      sessionAge: sessionAge,
      timeRemaining: timeRemaining,
      isExpiringSoon: timeRemaining < (60 * 60 * 1000),
      ipAddress: session.session.ipAddress,
      userAgent: session.session.userAgent
    };
  }

  generateSessionId() {
    return crypto.randomBytes(32).toString('hex');
  }

  encryptSession(sessionData) {
    try {
      const algorithm = 'aes-256-cbc';
      const iv = crypto.randomBytes(16);
      const key = crypto.createHash('sha256').update(this.encryptionKey).digest();
      
      const cipher = crypto.createCipheriv(algorithm, key, iv);
      let encrypted = cipher.update(JSON.stringify(sessionData), 'utf8', 'hex');
      encrypted += cipher.final('hex');

      return {
        encrypted: true,
        iv: iv.toString('hex'),
        data: encrypted,
        algorithm,
        createdAt: new Date().toISOString()
      };
    } catch (error) {
      logger.error('加密会话失败', { error: error.message });
      throw error;
    }
  }

  decryptSession(encryptedSession) {
    try {
      const algorithm = 'aes-256-cbc';
      const iv = Buffer.from(encryptedSession.iv, 'hex');
      const key = crypto.createHash('sha256').update(this.encryptionKey).digest();
      
      const decipher = crypto.createDecipheriv(algorithm, key, iv);
      let decrypted = decipher.update(encryptedSession.data, 'hex', 'utf8');
      decrypted += decipher.final('utf8');

      return JSON.parse(decrypted);
    } catch (error) {
      logger.error('解密会话失败', { error: error.message });
      throw error;
    }
  }

  hashPassword(password, salt = null) {
    if (!salt) {
      salt = crypto.randomBytes(16).toString('hex');
    }
    
    const hash = crypto.pbkdf2Sync(password, salt, 1000, 64, 'sha512').toString('hex');
    
    return {
      salt,
      hash
    };
  }

  verifyPassword(password, storedHash, storedSalt) {
    const { hash } = this.hashPassword(password, storedSalt);
    return hash === storedHash;
  }

  cleanupExpiredSessions() {
    try {
      const session = this.getSession();
      if (session.success) {
        const now = new Date();
        const expiresAt = new Date(session.session.expiresAt);
        
        if (now > expiresAt) {
          logger.info('清理过期会话', {
            sessionId: session.session.sessionId,
            username: session.session.username
          });
          this.destroySession();
          return { cleaned: true, reason: 'expired' };
        }
      }
      return { cleaned: false };
    } catch (error) {
      logger.error('清理会话失败', { error: error.message });
      return { cleaned: false, error: error.message };
    }
  }

  getSecurityInfo() {
    return {
      encryptionEnabled: true,
      algorithm: 'aes-256-cbc',
      sessionMaxAge: this.sessionMaxAge,
      sessionMaxAgeFormatted: `${Math.floor(this.sessionMaxAge / (60 * 60 * 1000))}小时`,
      sessionDir: this.sessionDir,
      sessionFile: this.sessionFile
    };
  }
}

const sessionManager = new SessionManager();

module.exports = {
  SessionManager,
  sessionManager,
  SESSION_MAX_AGE
};
