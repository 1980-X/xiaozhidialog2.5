const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { logger, OperationType } = require('./logger');

const DATA_ROOT = path.join(__dirname, 'data');
const ENCRYPTION_KEY = process.env.DATA_ENCRYPTION_KEY || 'default-key-change-in-production';

class DataManager {
  constructor() {
    this.dataRoot = DATA_ROOT;
    this.agentDataPath = path.join(DATA_ROOT, 'agents');
    this.analysisPath = path.join(DATA_ROOT, 'analysis');
    this.sharedPath = path.join(DATA_ROOT, 'shared');
    
    this.ensureDirectories();
    logger.info('数据管理器初始化完成', {
      dataRoot: this.dataRoot,
      agentDataPath: this.agentDataPath
    });
  }

  ensureDirectories() {
    const dirs = [this.dataRoot, this.agentDataPath, this.analysisPath, this.sharedPath];
    dirs.forEach(dir => {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    });
  }

  getAgentDataDir(agentName) {
    const sanitizedAgentName = this.sanitizeFileName(agentName);
    return path.join(this.agentDataPath, sanitizedAgentName);
  }

  sanitizeFileName(fileName) {
    return fileName.replace(/[^a-zA-Z0-9_-]/g, '_');
  }

  async saveAgentData(agentName, data, options = {}) {
    const agentDir = this.getAgentDataDir(agentName);
    
    if (!fs.existsSync(agentDir)) {
      fs.mkdirSync(agentDir, { recursive: true });
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const fileName = options.fileName || `data-${timestamp}.json`;
    const filePath = path.join(agentDir, fileName);

    try {
      const dataToSave = {
        ...data,
        metadata: {
          agentName,
          savedAt: new Date().toISOString(),
          ...options.metadata
        }
      };

      if (options.encrypt) {
        const encryptedData = this.encryptData(dataToSave);
        fs.writeFileSync(filePath, JSON.stringify(encryptedData, null, 2));
      } else {
        fs.writeFileSync(filePath, JSON.stringify(dataToSave, null, 2));
      }

      const latestPath = path.join(agentDir, 'latest.json');
      fs.writeFileSync(latestPath, JSON.stringify(dataToSave, null, 2));

      logger.logDataAccess('agent_data', agentName, 'system', 'write', {
        filePath,
        dataSize: JSON.stringify(data).length,
        encrypted: !!options.encrypt
      });

      return {
        success: true,
        filePath,
        latestPath
      };
    } catch (error) {
      logger.error('保存智能体数据失败', {
        agentName,
        error: error.message,
        stack: error.stack
      });
      return {
        success: false,
        error: error.message
      };
    }
  }

  getAgentData(agentName, options = {}) {
    const agentDir = this.getAgentDataDir(agentName);
    
    if (!fs.existsSync(agentDir)) {
      logger.warn('智能体数据目录不存在', { agentName });
      return {
        success: false,
        error: '数据不存在'
      };
    }

    const fileName = options.fileName || 'latest.json';
    const filePath = path.join(agentDir, fileName);

    if (!fs.existsSync(filePath)) {
      logger.warn('智能体数据文件不存在', { agentName, fileName });
      return {
        success: false,
        error: '文件不存在'
      };
    }

    try {
      const fileContent = fs.readFileSync(filePath, 'utf8');
      let data = JSON.parse(fileContent);

      if (options.decrypt && data.encrypted) {
        data = this.decryptData(data);
      }

      logger.logDataAccess('agent_data', agentName, 'system', 'read', {
        fileName,
        dataSize: fileContent.length
      });

      return {
        success: true,
        data,
        filePath
      };
    } catch (error) {
      logger.error('读取智能体数据失败', {
        agentName,
        error: error.message
      });
      return {
        success: false,
        error: error.message
      };
    }
  }

  listAgentDataFiles(agentName, options = {}) {
    const agentDir = this.getAgentDataDir(agentName);
    
    if (!fs.existsSync(agentDir)) {
      return [];
    }

    try {
      const files = fs.readdirSync(agentDir)
        .filter(f => f.endsWith('.json'))
        .map(file => {
          const filePath = path.join(agentDir, file);
          const stats = fs.statSync(filePath);
          return {
            filename: file,
            size: stats.size,
            createdAt: stats.birthtime,
            modifiedAt: stats.mtime
          };
        });

      if (options.excludeLatest) {
        return files.filter(f => f.filename !== 'latest.json');
      }

      return files;
    } catch (error) {
      logger.error('列出智能体数据文件失败', {
        agentName,
        error: error.message
      });
      return [];
    }
  }

  deleteAgentData(agentName, fileName) {
    const agentDir = this.getAgentDataDir(agentName);
    const filePath = path.join(agentDir, fileName);

    if (!fs.existsSync(filePath)) {
      return {
        success: false,
        error: '文件不存在'
      };
    }

    try {
      fs.unlinkSync(filePath);
      
      logger.logDataAccess('agent_data', agentName, 'system', 'delete', {
        fileName
      });

      return {
        success: true,
        message: '删除成功'
      };
    } catch (error) {
      logger.error('删除智能体数据失败', {
        agentName,
        error: error.message
      });
      return {
        success: false,
        error: error.message
      };
    }
  }

  saveAnalysis(agentName, analysisData) {
    if (!fs.existsSync(this.analysisPath)) {
      fs.mkdirSync(this.analysisPath, { recursive: true });
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const fileName = `analysis-${agentName}-${timestamp}.json`;
    const filePath = path.join(this.analysisPath, fileName);

    try {
      const dataToSave = {
        agentName,
        analysis: analysisData,
        analyzedAt: new Date().toISOString()
      };

      fs.writeFileSync(filePath, JSON.stringify(dataToSave, null, 2));

      const latestPath = path.join(this.analysisPath, `analysis-${agentName}-latest.json`);
      fs.writeFileSync(latestPath, JSON.stringify(dataToSave, null, 2));

      logger.logDataAccess('analysis', agentName, 'system', 'write', {
        filePath
      });

      return {
        success: true,
        filePath,
        latestPath
      };
    } catch (error) {
      logger.error('保存分析结果失败', {
        agentName,
        error: error.message
      });
      return {
        success: false,
        error: error.message
      };
    }
  }

  getAnalysis(agentName, options = {}) {
    const fileName = options.latest !== false ? 
      `analysis-${agentName}-latest.json` : 
      `analysis-${agentName}-${options.timestamp}.json`;
    
    const filePath = path.join(this.analysisPath, fileName);

    if (!fs.existsSync(filePath)) {
      return {
        success: false,
        error: '分析结果不存在'
      };
    }

    try {
      const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      
      logger.logDataAccess('analysis', agentName, 'system', 'read', {
        fileName
      });

      return {
        success: true,
        data,
        filePath
      };
    } catch (error) {
      logger.error('读取分析结果失败', {
        agentName,
        error: error.message
      });
      return {
        success: false,
        error: error.message
      };
    }
  }

  encryptData(data) {
    try {
      const algorithm = 'aes-256-cbc';
      const iv = crypto.randomBytes(16);
      const key = crypto.createHash('sha256').update(ENCRYPTION_KEY).digest();
      
      const cipher = crypto.createCipheriv(algorithm, key, iv);
      let encrypted = cipher.update(JSON.stringify(data), 'utf8', 'hex');
      encrypted += cipher.final('hex');

      return {
        encrypted: true,
        iv: iv.toString('hex'),
        data: encrypted,
        algorithm
      };
    } catch (error) {
      logger.error('加密数据失败', { error: error.message });
      throw error;
    }
  }

  decryptData(encryptedData) {
    try {
      const algorithm = 'aes-256-cbc';
      const iv = Buffer.from(encryptedData.iv, 'hex');
      const key = crypto.createHash('sha256').update(ENCRYPTION_KEY).digest();
      
      const decipher = crypto.createDecipheriv(algorithm, key, iv);
      let decrypted = decipher.update(encryptedData.data, 'hex', 'utf8');
      decrypted += decipher.final('utf8');

      return JSON.parse(decrypted);
    } catch (error) {
      logger.error('解密数据失败', { error: error.message });
      throw error;
    }
  }

  migrateExistingData() {
    logger.info('开始迁移现有数据到隔离结构');
    
    try {
      const files = fs.readdirSync(this.dataRoot)
        .filter(f => f.endsWith('.json') && f.startsWith('agent') && !f.includes('analysis'));

      let migratedCount = 0;

      files.forEach(file => {
        const match = file.match(/^(agent\d+)/);
        if (match) {
          const agentName = match[1];
          const filePath = path.join(this.dataRoot, file);
          
          try {
            const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
            
            this.saveAgentData(agentName, data, {
              fileName: file,
              metadata: {
                migratedFrom: filePath,
                migratedAt: new Date().toISOString()
              }
            });

            migratedCount++;
            logger.info(`数据迁移成功：${file} -> ${agentName}/`);
          } catch (error) {
            logger.error(`数据迁移失败：${file}`, { error: error.message });
          }
        }
      });

      logger.info(`数据迁移完成，共迁移 ${migratedCount} 个文件`);
      return {
        success: true,
        migratedCount
      };
    } catch (error) {
      logger.error('数据迁移失败', { error: error.message });
      return {
        success: false,
        error: error.message
      };
    }
  }

  getDataStorageStats() {
    try {
      const stats = {
        totalAgents: 0,
        totalAnalysis: 0,
        totalSize: 0,
        agents: []
      };

      if (fs.existsSync(this.agentDataPath)) {
        const agentDirs = fs.readdirSync(this.agentDataPath);
        stats.totalAgents = agentDirs.length;

        agentDirs.forEach(agentName => {
          const agentDir = path.join(this.agentDataPath, agentName);
          const files = fs.readdirSync(agentDir);
          const totalSize = files.reduce((sum, file) => {
            const filePath = path.join(agentDir, file);
            return sum + fs.statSync(filePath).size;
          }, 0);

          stats.agents.push({
            name: agentName,
            fileCount: files.length,
            totalSize
          });

          stats.totalSize += totalSize;
        });
      }

      if (fs.existsSync(this.analysisPath)) {
        const analysisFiles = fs.readdirSync(this.analysisPath);
        stats.totalAnalysis = analysisFiles.length;
      }

      return stats;
    } catch (error) {
      logger.error('获取存储统计失败', { error: error.message });
      return null;
    }
  }
}

const dataManager = new DataManager();

module.exports = {
  DataManager,
  dataManager
};
