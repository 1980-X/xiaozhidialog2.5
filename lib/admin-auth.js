const crypto = require('crypto');
const { logger } = require('../logger');

const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';
const TOKEN_MAX_AGE = parseInt(process.env.ADMIN_TOKEN_MAX_AGE) || 24 * 60 * 60 * 1000;

if (!process.env.ADMIN_USERNAME || !process.env.ADMIN_PASSWORD) {
  logger.warn('安全警告：管理员凭据使用默认值，请在 .env 中配置 ADMIN_USERNAME 和 ADMIN_PASSWORD');
  console.warn('[安全警告] 管理员凭据使用默认值，请在 .env 中配置 ADMIN_USERNAME 和 ADMIN_PASSWORD');
}

const adminTokens = new Map();

function generateAdminToken() {
  return crypto.randomBytes(32).toString('hex');
}

function createAdminToken() {
  const token = generateAdminToken();
  adminTokens.set(token, {
    createdAt: Date.now()
  });
  return token;
}

function verifyAdminCredentials(username, password) {
  return username === ADMIN_USERNAME && password === ADMIN_PASSWORD;
}

function verifyAdminToken(req, res, next) {
  const token = req.headers['authorization']?.replace('Bearer ', '') || req.query.token;
  if (!token) {
    return res.status(401).json({
      success: false,
      error: '未授权访问，请先登录'
    });
  }

  const tokenData = adminTokens.get(token);
  if (!tokenData) {
    return res.status(401).json({
      success: false,
      error: 'Token 无效，请重新登录'
    });
  }

  if (Date.now() - tokenData.createdAt > TOKEN_MAX_AGE) {
    adminTokens.delete(token);
    return res.status(401).json({
      success: false,
      error: 'Token 已过期，请重新登录'
    });
  }

  next();
}

function removeAdminToken(token) {
  return adminTokens.delete(token);
}

function cleanupExpiredTokens() {
  const now = Date.now();
  for (const [token, data] of adminTokens) {
    if (now - data.createdAt > TOKEN_MAX_AGE) {
      adminTokens.delete(token);
    }
  }
}

setInterval(cleanupExpiredTokens, 60 * 60 * 1000);

module.exports = {
  ADMIN_USERNAME,
  ADMIN_PASSWORD,
  generateAdminToken,
  createAdminToken,
  verifyAdminCredentials,
  verifyAdminToken,
  removeAdminToken,
  cleanupExpiredTokens
};
