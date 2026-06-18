require('dotenv').config();

const CONFIG_SCHEMA = {
  SILICONFLOW_API_KEY: {
    required: true,
    type: 'string',
    description: '硅基流动 API 密钥',
    sensitive: true,
    validate: (value) => {
      if (!value || value === 'your_api_key_here') {
        return { valid: false, message: '请配置有效的 API 密钥' };
      }
      if (!value.startsWith('sk-')) {
        return { valid: false, message: 'API 密钥格式无效，应以 sk- 开头' };
      }
      return { valid: true };
    }
  },
  XIAOZHI_USERNAME: {
    required: true,
    type: 'string',
    description: '小智平台用户名',
    validate: (value) => {
      if (!value || value === 'your_username') {
        return { valid: false, message: '请配置小智平台用户名' };
      }
      return { valid: true };
    }
  },
  XIAOZHI_PASSWORD: {
    required: true,
    type: 'string',
    description: '小智平台密码',
    sensitive: true,
    validate: (value) => {
      if (!value || value === 'your_password') {
        return { valid: false, message: '请配置小智平台密码' };
      }
      return { valid: true };
    }
  },
  SERVER_PORT: {
    required: false,
    type: 'number',
    description: '服务器端口',
    default: 3000,
    validate: (value) => {
      const port = parseInt(value);
      if (isNaN(port) || port < 1 || port > 65535) {
        return { valid: false, message: '端口号必须在 1-65535 之间' };
      }
      return { valid: true };
    }
  },
  SESSION_ENCRYPTION_KEY: {
    required: false,
    type: 'string',
    description: '会话加密密钥',
    sensitive: true,
    default: 'change-this-to-a-random-string-in-production',
    validate: (value) => {
      if (!value) {
        return { valid: true, warning: '使用默认加密密钥，生产环境请配置自定义密钥' };
      }
      if (value === 'change-this-to-a-random-string-in-production') {
        return { valid: true, warning: '使用默认加密密钥，生产环境请配置自定义密钥' };
      }
      if (value.length < 32) {
        return { valid: true, warning: '加密密钥长度建议至少 32 个字符' };
      }
      return { valid: true };
    }
  },
  DATA_ENCRYPTION_KEY: {
    required: false,
    type: 'string',
    description: '数据加密密钥',
    sensitive: true,
    default: 'change-this-to-a-random-string-in-production',
    validate: (value) => {
      if (!value) {
        return { valid: true, warning: '使用默认加密密钥，生产环境请配置自定义密钥' };
      }
      if (value === 'change-this-to-a-random-string-in-production') {
        return { valid: true, warning: '使用默认加密密钥，生产环境请配置自定义密钥' };
      }
      if (value.length < 32) {
        return { valid: true, warning: '加密密钥长度建议至少 32 个字符' };
      }
      return { valid: true };
    }
  },
  SESSION_MAX_AGE: {
    required: false,
    type: 'number',
    description: '会话最大存活时间（毫秒）',
    default: 86400000,
    validate: (value) => {
      const age = parseInt(value);
      if (isNaN(age) || age < 60000) {
        return { valid: false, message: '会话最大存活时间必须至少 60000 毫秒（1分钟）' };
      }
      return { valid: true };
    }
  },
  SYNC_INTERVAL: {
    required: false,
    type: 'number',
    description: '同步间隔（分钟）',
    default: 60,
    validate: (value) => {
      const interval = parseInt(value);
      if (isNaN(interval) || interval < 1) {
        return { valid: false, message: '同步间隔必须至少 1 分钟' };
      }
      return { valid: true };
    }
  },
  SYNC_ENABLED: {
    required: false,
    type: 'boolean',
    description: '是否启用定时同步',
    default: true,
    validate: (value) => {
      return { valid: true };
    }
  },
  AUTO_LOGIN_ON_START: {
    required: false,
    type: 'boolean',
    description: '启动时是否自动登录',
    default: true,
    validate: (value) => {
      return { valid: true };
    }
  },
  AUTO_SYNC_ON_START: {
    required: false,
    type: 'boolean',
    description: '启动时是否自动同步',
    default: true,
    validate: (value) => {
      return { valid: true };
    }
  },
  LOG_RETENTION_DAYS: {
    required: false,
    type: 'number',
    description: '日志保留天数',
    default: 30,
    validate: (value) => {
      const days = parseInt(value);
      if (isNaN(days) || days < 1) {
        return { valid: false, message: '日志保留天数必须至少 1 天' };
      }
      return { valid: true };
    }
  },
  MAX_LOG_SIZE: {
    required: false,
    type: 'number',
    description: '单个日志文件最大大小（字节）',
    default: 10485760,
    validate: (value) => {
      const size = parseInt(value);
      if (isNaN(size) || size < 1024) {
        return { valid: false, message: '日志文件大小必须至少 1024 字节' };
      }
      return { valid: true };
    }
  },
  MAX_LOG_FILES: {
    required: false,
    type: 'number',
    description: '最大日志文件数量',
    default: 30,
    validate: (value) => {
      const count = parseInt(value);
      if (isNaN(count) || count < 1) {
        return { valid: false, message: '日志文件数量必须至少 1 个' };
      }
      return { valid: true };
    }
  },
  ANALYSIS_CACHE_TTL: {
    required: false,
    type: 'number',
    description: '分析缓存 TTL（毫秒）',
    default: 600000,
    validate: (value) => {
      const ttl = parseInt(value);
      if (isNaN(ttl) || ttl < 0) {
        return { valid: false, message: '缓存 TTL 不能为负数' };
      }
      return { valid: true };
    }
  },
  ANALYSIS_RESULT_CACHE_TTL: {
    required: false,
    type: 'number',
    description: '分析结果缓存 TTL（毫秒）',
    default: 1800000,
    validate: (value) => {
      const ttl = parseInt(value);
      if (isNaN(ttl) || ttl < 0) {
        return { valid: false, message: '缓存 TTL 不能为负数' };
      }
      return { valid: true };
    }
  },
  DATABASE_PATH: {
    required: false,
    type: 'string',
    description: '数据库路径',
    validate: (value) => {
      return { valid: true };
    }
  }
};

function validateConfig() {
  const results = {
    valid: true,
    errors: [],
    warnings: [],
    config: {}
  };

  for (const [key, schema] of Object.entries(CONFIG_SCHEMA)) {
    const envValue = process.env[key];
    const value = envValue !== undefined ? envValue : schema.default;

    if (schema.type === 'number') {
      results.config[key] = value !== undefined ? parseInt(value) : schema.default;
    } else if (schema.type === 'boolean') {
      results.config[key] = value === 'true' || value === true;
    } else {
      results.config[key] = value !== undefined ? value : schema.default;
    }

    if (schema.required && (value === undefined || value === '')) {
      results.valid = false;
      results.errors.push({
        key,
        message: `缺少必需配置项: ${key} (${schema.description})`
      });
      continue;
    }

    if (value !== undefined && schema.validate) {
      const validationResult = schema.validate(value);
      if (!validationResult.valid) {
        results.valid = false;
        results.errors.push({
          key,
          message: `${key}: ${validationResult.message}`
        });
      }
      if (validationResult.warning) {
        results.warnings.push({
          key,
          message: `${key}: ${validationResult.warning}`
        });
      }
    }
  }

  return results;
}

function getConfig() {
  const config = {};
  
  for (const [key, schema] of Object.entries(CONFIG_SCHEMA)) {
    const envValue = process.env[key];
    
    if (schema.type === 'number') {
      config[key] = envValue !== undefined ? parseInt(envValue) : schema.default;
    } else if (schema.type === 'boolean') {
      config[key] = envValue === 'true' || (envValue === undefined && schema.default === true);
    } else {
      config[key] = envValue !== undefined ? envValue : schema.default;
    }
  }
  
  return config;
}

function printConfig() {
  const config = getConfig();
  
  console.log('\n========================================');
  console.log('       当前配置信息');
  console.log('========================================\n');
  
  const categories = {
    'API 配置': ['SILICONFLOW_API_KEY'],
    '小智平台配置': ['XIAOZHI_USERNAME', 'XIAOZHI_PASSWORD'],
    '服务器配置': ['SERVER_PORT'],
    '安全配置': ['SESSION_ENCRYPTION_KEY', 'DATA_ENCRYPTION_KEY', 'SESSION_MAX_AGE'],
    '同步配置': ['SYNC_INTERVAL', 'SYNC_ENABLED', 'AUTO_LOGIN_ON_START', 'AUTO_SYNC_ON_START'],
    '日志配置': ['LOG_RETENTION_DAYS', 'MAX_LOG_SIZE', 'MAX_LOG_FILES'],
    '缓存配置': ['ANALYSIS_CACHE_TTL', 'ANALYSIS_RESULT_CACHE_TTL'],
    '数据库配置': ['DATABASE_PATH']
  };
  
  for (const [category, keys] of Object.entries(categories)) {
    console.log(`【${category}】`);
    for (const key of keys) {
      const schema = CONFIG_SCHEMA[key];
      let value = config[key];
      
      if (schema && schema.sensitive && value) {
        if (key.includes('PASSWORD')) {
          value = '******';
        } else if (key.includes('KEY')) {
          value = value.substring(0, 8) + '...' + value.substring(value.length - 4);
        }
      }
      
      console.log(`  ${key}: ${value}`);
      if (schema) {
        console.log(`    描述: ${schema.description}`);
      }
    }
    console.log('');
  }
  
  console.log('========================================\n');
}

function printValidationResults(results) {
  if (results.valid) {
    console.log('✅ 配置验证通过\n');
  } else {
    console.log('❌ 配置验证失败\n');
  }
  
  if (results.errors.length > 0) {
    console.log('错误信息:');
    results.errors.forEach((error, index) => {
      console.log(`  ${index + 1}. [${error.key}] ${error.message}`);
    });
    console.log('');
  }
  
  if (results.warnings.length > 0) {
    console.log('警告信息:');
    results.warnings.forEach((warning, index) => {
      console.log(`  ${index + 1}. [${warning.key}] ${warning.message}`);
    });
    console.log('');
  }
  
  return results.valid;
}

module.exports = {
  validateConfig,
  getConfig,
  printConfig,
  printValidationResults,
  CONFIG_SCHEMA
};

if (require.main === module) {
  console.log('正在验证配置...\n');
  const results = validateConfig();
  printValidationResults(results);
  printConfig();
  
  if (!results.valid) {
    process.exit(1);
  }
}
