const { sessionManager } = require('./session-manager');
const { logger, OperationType } = require('./logger');

const securityMiddleware = {
  logRequest(req, res, next) {
    const start = Date.now();
    
    res.on('finish', () => {
      const duration = Date.now() - start;
      logger.logApiCall(
        req.path,
        req.method,
        req.session?.userId || 'anonymous',
        res.statusCode,
        duration,
        {
          ipAddress: req.ip || req.connection.remoteAddress,
          userAgent: req.get('user-agent')
        }
      );
    });

    next();
  },

  requireAuth(req, res, next) {
    const session = sessionManager.getSession();
    
    if (!session.success) {
      logger.warn('未授权的访问尝试', {
        path: req.path,
        method: req.method,
        ipAddress: req.ip || req.connection.remoteAddress
      });
      
      return res.status(401).json({
        success: false,
        error: '未授权访问，请先登录'
      });
    }

    req.session = session.session;
    req.userId = session.session.userId;
    req.username = session.session.username;
    
    next();
  },

  validateRequest(schema) {
    return (req, res, next) => {
      const errors = [];
      const data = req.method === 'GET' ? req.query : req.body;

      Object.keys(schema).forEach(field => {
        const rules = schema[field];
        const value = data[field];

        if (rules.required && (value === undefined || value === null || value === '')) {
          errors.push(`${field} 是必填项`);
          return;
        }

        if (value !== undefined && rules.type) {
          const actualType = Array.isArray(value) ? 'array' : typeof value;
          if (actualType !== rules.type) {
            errors.push(`${field} 类型错误，期望 ${rules.type}`);
          }
        }

        if (value !== undefined && rules.minLength && value.length < rules.minLength) {
          errors.push(`${field} 长度不能少于 ${rules.minLength} 个字符`);
        }

        if (value !== undefined && rules.maxLength && value.length > rules.maxLength) {
          errors.push(`${field} 长度不能超过 ${rules.maxLength} 个字符`);
        }

        if (value !== undefined && rules.pattern && !rules.pattern.test(value)) {
          errors.push(`${field} 格式不正确`);
        }
      });

      if (errors.length > 0) {
        return res.status(400).json({
          success: false,
          errors
        });
      }

      next();
    };
  },

  rateLimit(options = {}) {
    const {
      windowMs = 60 * 1000,
      maxRequests = 100,
      message = '请求过于频繁，请稍后再试'
    } = options;

    const requests = new Map();

    setInterval(() => {
      const now = Date.now();
      for (const [ip, timestamps] of requests) {
        const valid = timestamps.filter(t => t > now - windowMs);
        if (valid.length === 0) {
          requests.delete(ip);
        } else {
          requests.set(ip, valid);
        }
      }
    }, 10 * 60 * 1000);

    return (req, res, next) => {
      const ip = req.ip || req.connection.remoteAddress;
      const now = Date.now();
      const windowStart = now - windowMs;

      if (!requests.has(ip)) {
        requests.set(ip, []);
      }

      const ipRequests = requests.get(ip);
      const validRequests = ipRequests.filter(timestamp => timestamp > windowStart);

      if (validRequests.length >= maxRequests) {
        logger.warn('触发速率限制', {
          ipAddress: ip,
          path: req.path,
          requestCount: validRequests.length
        });

        return res.status(429).json({
          success: false,
          error: message
        });
      }

      validRequests.push(now);
      requests.set(ip, validRequests);

      next();
    };
  },

  sanitizeInput(input) {
    if (typeof input !== 'string') {
      return input;
    }

    return input
      .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
      .replace(/on\w+\s*=\s*["'][^"']*["']/gi, '')
      .trim();
  },

  cors(options = {}) {
    const {
      allowedOrigins = process.env.CORS_ORIGINS ? process.env.CORS_ORIGINS.split(',').map(s => s.trim()) : [],
      allowedMethods = ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders = ['Content-Type', 'Authorization'],
      credentials = true
    } = options;

    return (req, res, next) => {
      const origin = req.get('origin');

      if (allowedOrigins.length > 0 && (allowedOrigins.includes(origin))) {
        res.header('Access-Control-Allow-Origin', origin);
        res.header('Access-Control-Allow-Credentials', credentials.toString());
      }

      res.header('Access-Control-Allow-Methods', allowedMethods.join(', '));
      res.header('Access-Control-Allow-Headers', allowedHeaders.join(', '));

      if (req.method === 'OPTIONS') {
        return res.sendStatus(200);
      }

      next();
    };
  }
};

module.exports = {
  securityMiddleware
};
