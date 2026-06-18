const fs = require('fs');
const path = require('path');
const { siliconFlowClient, PSYCHOLOGY_MODEL } = require('./siliconflow.js');
const { TopicDAO, RecordDAO } = require('./database/chat-dao');
const analysisDAO = require('./database/analysis-dao');
const agentDAO = require('./database/agent-dao');
const { XIAOZHI_USERNAME } = require('./auto-login');

/**
 * 心理分析服务
 * 使用配置的模型对聊天记录进行心理分析
 * 结合硅基流动 api 提示词.txt 中的提示词进行分析
 */
class PsychologyAnalyzeService {
  constructor() {
    this.dataPath = path.join(__dirname, 'data');
    this.analysisPath = path.join(__dirname, 'data', 'analysis');
    this.promptFilePath = path.join(__dirname, '硅基流动 api 提示词.txt');
    
    // 加载提示词
    this.analysisPrompt = this.loadAnalysisPrompt();
    
    // 确保分析结果目录存在
    if (!fs.existsSync(this.analysisPath)) {
      fs.mkdirSync(this.analysisPath, { recursive: true });
    }
    
    // 聊天记录缓存（内存）
    this.chatsCache = new Map();
    this.analysisCache = new Map();
    this.cacheMaxSize = 50;
    // 缓存有效期 10 分钟（可配置）
    this.cacheTTL = parseInt(process.env.ANALYSIS_CACHE_TTL) || 10 * 60 * 1000;
    // 分析结果缓存有效期 30 分钟（可配置）
    this.analysisCacheTTL = parseInt(process.env.ANALYSIS_RESULT_CACHE_TTL) || 30 * 60 * 1000;
  }
  
  /**
   * 缓存聊天记录
   */
  cacheChats(agentName, chats) {
    if (this.chatsCache.size >= this.cacheMaxSize) {
      const oldestKey = this.chatsCache.keys().next().value;
      this.chatsCache.delete(oldestKey);
    }
    this.chatsCache.set(agentName, {
      data: chats,
      timestamp: Date.now()
    });
    console.log(`已缓存 ${agentName} 的聊天记录，话题数：${chats.length}`);
  }
  
  /**
   * 获取缓存的聊天记录
   */
  getCachedChats(agentName) {
    const cached = this.chatsCache.get(agentName);
    if (!cached) return null;
    
    // 检查是否过期
    if (Date.now() - cached.timestamp > this.cacheTTL) {
      this.chatsCache.delete(agentName);
      return null;
    }
    
    return cached.data;
  }
  
  /**
   * 清除缓存
   */
  clearCache(agentName) {
    if (agentName) {
      this.chatsCache.delete(agentName);
      this.analysisCache.delete(agentName);
    } else {
      this.chatsCache.clear();
      this.analysisCache.clear();
    }
  }
  
  /**
   * 检查是否需要重新分析
   * 如果自上次分析后有新的聊天记录或新的同步,则需要重新分析
   */
  checkIfNeedReanalyze(agentId, agentName) {
    try {
      const syncLogDAO = require('./database/sync-log-dao');
      
      const lastAnalysis = analysisDAO.getLatestByAgent(agentId, 'psychology');
      if (!lastAnalysis) {
        console.log(`[智能缓存] ${agentName} 没有历史分析记录，需要重新分析`);
        return { needReanalyze: true, reason: 'no_analysis_history' };
      }
      
      const lastAnalysisTime = new Date(lastAnalysis.analyzed_at);
      
      const lastSync = syncLogDAO.getLatestSuccessful('full_sync');
      if (lastSync && lastSync.completed_at) {
        const lastSyncTime = new Date(lastSync.completed_at);
        if (lastSyncTime > lastAnalysisTime) {
          console.log(`[智能缓存] ${agentName} 有新的数据同步，需要重新分析`);
          return { 
            needReanalyze: true, 
            reason: 'new_sync',
            lastAnalysisTime: lastAnalysisTime.toISOString(),
            lastSyncTime: lastSyncTime.toISOString()
          };
        }
      }
      
      const dateRange = RecordDAO.getDateRange(agentId);
      if (dateRange && dateRange.last_message) {
        const lastMessageTime = new Date(dateRange.last_message);
        if (lastMessageTime > lastAnalysisTime) {
          console.log(`[智能缓存] ${agentName} 有新的聊天记录，需要重新分析`);
          return { 
            needReanalyze: true, 
            reason: 'new_messages',
            lastAnalysisTime: lastAnalysisTime.toISOString(),
            lastMessageTime: lastMessageTime.toISOString()
          };
        }
      }
      
      console.log(`[智能缓存] ${agentName} 没有新数据，可以使用缓存的分析结果`);
      return { 
        needReanalyze: false, 
        reason: 'no_new_data',
        lastAnalysisTime: lastAnalysisTime.toISOString()
      };
      
    } catch (error) {
      console.error(`[智能缓存] 检查失败:`, error.message);
      return { needReanalyze: true, reason: 'check_failed', error: error.message };
    }
  }

  /**
   * 缓存分析结果
   */
  cacheAnalysis(agentName, analysis) {
    if (this.analysisCache.size >= this.cacheMaxSize) {
      const oldestKey = this.analysisCache.keys().next().value;
      this.analysisCache.delete(oldestKey);
    }
    this.analysisCache.set(agentName, {
      data: analysis,
      timestamp: Date.now()
    });
    console.log(`已缓存 ${agentName} 的分析结果`);
  }
  
  /**
   * 获取缓存的分析结果
   */
  getCachedAnalysis(agentName) {
    const cached = this.analysisCache.get(agentName);
    if (!cached) return null;
    
    if (Date.now() - cached.timestamp > this.analysisCacheTTL) {
      this.analysisCache.delete(agentName);
      return null;
    }
    
    return cached.data;
  }
  
  /**
   * 根据 agent name 获取 agent id
   */
  getAgentIdByName(agentName) {
    const agents = agentDAO.findByName(agentName);
    if (agents && agents.length > 0) {
      return agents[0].agent_id;
    }
    return null;
  }
  
  /**
   * 从数据库读取聊天记录
   */
  getChatsFromDatabase(agentId) {
    try {
      const topics = TopicDAO.findByAgentId(agentId, { limit: 100 });
      if (!topics || topics.length === 0) {
        return null;
      }
      
      const chats = topics.map(topic => {
        const records = RecordDAO.findByTopicId(topic.topic_id, { limit: 1000, order: 'ASC' });
        const conversations = [];
        let currentConversation = { messages: [] };
        
        records.forEach(record => {
          currentConversation.messages.push({
            role: record.role,
            content: record.content
          });
        });
        
        if (currentConversation.messages.length > 0) {
          conversations.push(currentConversation);
        }
        
        return {
          topic: topic.title || '无主题',
          time: topic.created_at,
          conversations: conversations
        };
      });
      
      return chats;
    } catch (error) {
      console.error('从数据库读取聊天记录失败:', error.message);
      return null;
    }
  }

  tryParseJSON(text) {
    try {
      let jsonStr = text.trim();
      const codeBlockMatch = text.match(/```(?:json)?\s*\n?([\s\S]*?)\n?\s*```/);
      if (codeBlockMatch) {
        jsonStr = codeBlockMatch[1].trim();
      }
      if (!jsonStr.startsWith('{')) {
        const jsonMatch = text.match(/\{[\s\S]*"topicList"[\s\S]*\}/);
        if (jsonMatch) {
          jsonStr = jsonMatch[0];
        }
      }
      const parsed = JSON.parse(jsonStr);
      if (parsed && parsed.topicList) {
        const result = {};
        if (Array.isArray(parsed.topicList)) {
          result.topicList = parsed.topicList.map(t => ({
            time: t.time || t['对话时间'] || '-',
            topic: t.topic || t['对话主题'] || '-'
          }));
        }
        if (parsed.riskLevel) result.riskLevel = parsed.riskLevel;
        if (parsed.riskLevelEmoji) {
          result.riskLevelEmoji = parsed.riskLevelEmoji;
        } else if (parsed.riskLevel) {
          const emojiMap = { '低风险': '🔵', '中风险': '🟡', '高风险': '🔴' };
          result.riskLevelEmoji = emojiMap[parsed.riskLevel] || '🔵';
        }
        if (parsed.warningType) result.warningType = parsed.warningType;
        if (parsed.occurTime) result.occurTime = parsed.occurTime;
        if (parsed.riskStatement) result.riskStatement = parsed.riskStatement;
        if (parsed.suggestion) result.suggestion = parsed.suggestion;
        return result;
      }
    } catch (e) {}
    return null;
  }

  /**
   * 解析新的输出格式
   */
  parseAnalysisResult(resultText) {
    const analysis = {
      topicList: [],
      riskLevel: '低风险',
      riskLevelEmoji: '🔵',
      warningType: '无',
      occurTime: '-',
      riskStatement: '-',
      suggestion: '',
      rawText: resultText
    };
    
    try {
      let cleanedText = resultText;
      
      const thinkingPatterns = [
        /Thinking Process:[\s\S]*?(?=\n\s*一、)/,
        /Thinking Process:[\s\S]*?(?=\n\s*【)/,
        /Thinking Process:[\s\S]*?(?=一、\s*近)/,
        /<think>[\s\S]*?<\/think>/,
        /<think>[\s\S]*?<\/think>/,
        /Thought:[\s\S]*?(?=\n\s*一、)/,
        /Reasoning:[\s\S]*?(?=\n\s*一、)/,
        /Let me analyze[\s\S]*?(?=\n\s*一、)/i,
        /I'll analyze[\s\S]*?(?=\n\s*一、)/i,
        /Now I'll[\s\S]*?(?=\n\s*一、)/i,
      ];
      
      for (const pattern of thinkingPatterns) {
        if (pattern.test(cleanedText)) {
          cleanedText = cleanedText.replace(pattern, '').trim();
          break;
        }
      }
      
      if (cleanedText.includes('Thinking Process:')) {
        const thoughtIndex = cleanedText.indexOf('Thinking Process:');
        const sectionPatterns = [/一、\s*近/, /一、\s*近\s*3/, /二、\s*心/];
        let firstSectionIndex = -1;
        for (const pat of sectionPatterns) {
          const match = cleanedText.match(pat);
          if (match && (firstSectionIndex === -1 || match.index < firstSectionIndex)) {
            firstSectionIndex = match.index;
          }
        }
        if (firstSectionIndex > thoughtIndex) {
          cleanedText = cleanedText.substring(firstSectionIndex).trim();
        }
      }
      
      const jsonResult = this.tryParseJSON(cleanedText);
      if (jsonResult) {
        return {
          ...analysis,
          ...jsonResult,
          rawText: resultText
        };
      }
      
      cleanedText = cleanedText
        .replace(/\*\*(.+?)\*\*/g, '$1')
        .replace(/\*(.+?)\*/g, '$1')
        .replace(/__(.+?)__/g, '$1')
        .replace(/_(.+?)_/g, '$1')
        .replace(/~~(.+?)~~/g, '$1')
        .replace(/`{3}[\s\S]*?`{3}/g, '')
        .replace(/`(.+?)`/g, '$1')
        .replace(/^#{1,6}\s+/gm, '');
      
      const lines = cleanedText.split('\n');
      let currentSection = '';
      let topicListLines = [];
      let suggestionLines = [];
      let inSuggestion = false;
      
      for (const line of lines) {
        const trimmedLine = line.trim();
        const normalizedLine = trimmedLine.replace(/\s+/g, '');
        
        if (normalizedLine.includes('一、近') && normalizedLine.includes('对话时间') && normalizedLine.includes('主题列表')) {
          currentSection = 'topicList';
          continue;
        }
        
        if (normalizedLine.includes('二、') && (
          normalizedLine.includes('心理危机') || 
          normalizedLine.includes('预警') || 
          normalizedLine.includes('风险评估') ||
          normalizedLine.includes('三级风险')
        )) {
          currentSection = 'warning';
          continue;
        }
        
        if (currentSection === 'topicList') {
          if (trimmedLine.startsWith('- 暂无数据')) {
            analysis.topicList = [];
          } else if (/^\d+\.\s/.test(trimmedLine)) {
            topicListLines.push(trimmedLine);
          } else if (normalizedLine.startsWith('二、')) {
            currentSection = 'warning';
          }
        }
        
        if (currentSection === 'warning') {
          if (analysis.riskLevel === '低风险' && (normalizedLine.includes('风险等级') || normalizedLine.includes('评估结果'))) {
            let levelText = '';
            
            const match1 = trimmedLine.match(/【风险等级】\s*(.+)/);
            const match2 = trimmedLine.match(/\*{0,2}风险等级\*{0,2}[\s：:]*\s*(.+)/i);
            const match3 = trimmedLine.match(/\*{0,2}评估结果\*{0,2}[\s：:]*\s*(.+)/i);
            
            if (match1) levelText = match1[1];
            else if (match2) levelText = match2[1];
            else if (match3) levelText = match3[1];
            
            if (levelText) {
              levelText = levelText.replace(/\*+/g, '').trim();
              if (levelText.includes('🔴') || levelText.includes('高风险') || /^(高|极高)/.test(levelText)) {
                analysis.riskLevel = '高风险';
                analysis.riskLevelEmoji = '🔴';
              } else if (levelText.includes('🟡') || levelText.includes('中风险') || /^(中|中等)/.test(levelText)) {
                analysis.riskLevel = '中风险';
                analysis.riskLevelEmoji = '🟡';
              } else if (levelText.includes('🔵') || levelText.includes('低风险') || /^(低)/.test(levelText)) {
                analysis.riskLevel = '低风险';
                analysis.riskLevelEmoji = '🔵';
              }
            }
          }
          
          if (normalizedLine.includes('【预警分类】')) {
            const match = trimmedLine.match(/【预警分类】\s*(.+)/);
            if (match) {
              analysis.warningType = match[1].trim() || '无';
            }
          }
          
          if (normalizedLine.includes('【发生时间】')) {
            const match = trimmedLine.match(/【发生时间】\s*(.+)/);
            if (match) {
              analysis.occurTime = match[1].trim() || '-';
            }
          }
          
          if (normalizedLine.includes('【风险语句】')) {
            const match = trimmedLine.match(/【风险语句】\s*(.+)/);
            if (match) {
              analysis.riskStatement = match[1].trim().replace(/^["""]|["""]$/g, '') || '-';
            }
          }
          
          if (normalizedLine.includes('【处置建议】')) {
            inSuggestion = true;
            continue;
          }
          
          if (inSuggestion) {
            if (normalizedLine.startsWith('三、') || normalizedLine.startsWith('四、')) {
              inSuggestion = false;
            } else {
              const bulletMatch = trimmedLine.match(/^[\u2022\-\*]\s*/);
              if (bulletMatch || trimmedLine.length > 0) {
                suggestionLines.push(trimmedLine.replace(/^[\u2022\-\*]\s*/, ''));
              }
            }
          }
        }
      }
      
      analysis.topicList = topicListLines;
      analysis.suggestion = suggestionLines.join('\n');
      analysis.rawText = cleanedText;
      
      if (analysis.riskLevel === '低风险') {
        const section = cleanedText.match(/二、[\s\S]*?(?=三、|四、|$)/);
        const sectionText = section ? section[0] : '';
        
        const highPatterns = [/高风险/, /\*{0,2}风险等级\*{0,2}[\s：:]*\s*\*{0,2}高\*{0,2}/, /风险等级.*?高/];
        const mediumPatterns = [/中风险/, /\*{0,2}风险等级\*{0,2}[\s：:]*\s*\*{0,2}中\*{0,2}/, /风险等级.*?中/];
        
        const isHigh = highPatterns.some(p => p.test(sectionText));
        const isMedium = mediumPatterns.some(p => p.test(sectionText));
        
        if (isHigh && !/低风险/.test(sectionText)) {
          analysis.riskLevel = '高风险';
          analysis.riskLevelEmoji = '🔴';
        } else if (isMedium && !/低风险/.test(sectionText)) {
          analysis.riskLevel = '中风险';
          analysis.riskLevelEmoji = '🟡';
        }
      }
      
      if (analysis.riskLevel === '低风险') {
        analysis.occurTime = '-';
        analysis.riskStatement = '-';
      }
      
    } catch (error) {
      console.error('解析分析结果失败:', error.message);
    }
    
    return analysis;
  }

  /**
   * 加载 RAG 知识库
   */
  loadRAGKnowledge() {
    const ragPath = path.join(__dirname, 'doc', 'RAG.txt');
    if (fs.existsSync(ragPath)) {
      try {
        const content = fs.readFileSync(ragPath, 'utf8');
        return content;
      } catch (error) {
        console.error('加载 RAG 知识库失败:', error.message);
      }
    }
    return '';
  }

  /**
   * 执行心理分析（通用方法）
   */
  async performAnalysis(formattedChats, agentName, agentId = null) {
    console.log('聊天记录格式化完成，长度:', formattedChats.length);
    
    const systemPrompt = this.analysisPrompt;
    const ragKnowledge = this.loadRAGKnowledge();
    
    let ragSection = '';
    if (ragKnowledge) {
      ragSection = `\n\n【RAG知识库】心理危机识别指南：\n${ragKnowledge}`;
    }

    const userPrompt = `请基于以下对话数据进行心理危机预警分析：

${formattedChats}

请严格按以下步骤执行：
1. 提取近3天对话时间+主题列表（时间倒序）
2. 进行三级风险评估（低/中/高）
3. 定位风险语句（中/高风险时）
4. 防幻觉校验

【重要输出要求】
- 禁止输出任何内部推理过程（如"Thinking Process"、"<think"、"Let me analyze"等）
- 直接以"一、近3天对话时间+主题列表"开始输出
- 输出格式100%符合模板，无字段缺失/错位
- 风险判定有原文+知识库双重依据
- 高风险场景100%附带心理援助热线
- 语言要言简意赅，在满足格式要求的前提下尽量精简

【JSON输出格式】请同时按以下JSON格式输出（放在文本分析之后），方便程序解析：
\`\`\`json
{
  "topicList": [{"time": "对话时间", "topic": "对话主题"}],
  "riskLevel": "低风险/中风险/高风险",
  "riskLevelEmoji": "🔵/🟡/🔴",
  "warningType": "预警类型",
  "occurTime": "发生时间",
  "riskStatement": "风险陈述",
  "suggestion": "建议措施"
}
\`\`\`${ragSection}`;

    console.log('调用硅基流动 API 进行心理分析...');
    const analysisResult = await siliconFlowClient.chat({
      model: PSYCHOLOGY_MODEL,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ],
      maxTokens: 4096,
      temperature: 0.7,
      enableThinking: false,
      timeout: 300000
    });

    try {
      const analysis = this.parseAnalysisResult(analysisResult);
      
      console.log('心理分析完成:', {
        riskLevel: analysis.riskLevel,
        warningType: analysis.warningType,
        topicCount: analysis.topicList.length
      });
      
      const savedAt = await this.saveAnalysisResult(agentName, analysis, agentId);
      
      this.cacheAnalysis(agentName, analysis);
      
      return {
        success: true,
        analysis,
        savedAt
      };
    } catch (error) {
      console.error('解析分析结果失败:', error.message);
      return {
        success: false,
        error: '分析结果格式异常：' + error.message
      };
    }
  }

  /**
   * 保存分析结果到数据库和文件
   */
  async saveAnalysisResult(agentName, analysis, agentId = null) {
    let dbSaved = false;
    let filePath = null;
    
    // 保存到数据库
    if (agentId) {
      try {
        const dbResult = analysisDAO.create({
          agent_id: agentId,
          analysis_type: 'psychology',
          result: JSON.stringify(analysis),
          analyzed_at: new Date().toISOString(),
          model_used: PSYCHOLOGY_MODEL
        });
        console.log('分析结果已保存到数据库, ID:', dbResult.id);
        dbSaved = true;
      } catch (dbError) {
        console.error('保存分析结果到数据库失败:', dbError.message);
      }
    }
    
    // 保存到文件（作为备份）
    try {
      const analysisDir = path.join(__dirname, 'analysis');
      if (!fs.existsSync(analysisDir)) {
        fs.mkdirSync(analysisDir, { recursive: true });
      }
      
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      filePath = path.join(analysisDir, `${agentName}_${timestamp}.json`);
      
      const analysisData = {
        agent: agentName,
        agentId: agentId,
        analyzedAt: new Date().toISOString(),
        analysis: analysis,
        savedToDatabase: dbSaved
      };
      
      fs.writeFileSync(filePath, JSON.stringify(analysisData, null, 2));
      console.log('分析结果已保存到文件:', filePath);
      
      // 同时更新 latest 文件
      const latestPath = path.join(analysisDir, `${agentName}_latest.json`);
      fs.writeFileSync(latestPath, JSON.stringify(analysisData, null, 2));
    } catch (fileError) {
      console.error('保存分析结果到文件失败:', fileError.message);
    }
    
    return filePath;
  }

  /**
   * 加载分析提示词
   */
  loadAnalysisPrompt() {
    if (fs.existsSync(this.promptFilePath)) {
      try {
        const content = fs.readFileSync(this.promptFilePath, 'utf8');
        console.log('心理分析提示词加载成功，长度:', content.length);
        return content;
      } catch (error) {
        console.error('加载提示词失败:', error.message);
      }
    }
    // 默认提示词
    return `你是一位专业的青少年心理咨询师，擅长通过对话分析青少年的心理状态。
请根据提供的聊天记录，从专业角度进行心理分析，包括：
1. 情绪状态：分析用户表现出的主要情绪特征
2. 心理特征：总结用户的性格特点、思维模式
3. 潜在问题：识别可能存在的心理困扰或风险
4. 建议方案：给出专业的心理健康建议

请用中文回复，每个部分用清晰的段落表述，语气专业且温暖。`;
  }

  /**
   * 检查会话是否有效
   */
  async checkSessionValid() {
    try {
      const sessionDao = require('./database/session-dao');
      const session = sessionDao.getLatestSession(XIAOZHI_USERNAME);
      
      if (!session) {
        return { valid: false, reason: 'no_session' };
      }
      
      if (session.status !== 'active') {
        return { valid: false, reason: 'session_not_active' };
      }
      
      if (session.expires_at) {
        const expiresAt = new Date(session.expires_at);
        if (expiresAt < new Date()) {
          return { valid: false, reason: 'session_expired' };
        }
      }
      
      return { valid: true, session };
    } catch (error) {
      console.error('检查会话失败:', error.message);
      return { valid: false, reason: 'check_failed', error: error.message };
    }
  }

  /**
   * 查找智能体的聊天记录文件
   */
  findAgentChatFile(agentName) {
    if (!fs.existsSync(this.dataPath)) {
      return null;
    }
    
    const files = fs.readdirSync(this.dataPath);
    
    // 优先查找 _latest.json 文件
    const latestFile = files.find(f => 
      f.startsWith('agent') && 
      f.includes(agentName) && 
      f.endsWith('_latest.json')
    );
    
    if (latestFile) {
      return path.join(this.dataPath, latestFile);
    }
    
    // 其次查找任何包含 agent 名称的 json 文件
    const agentFile = files.find(f => 
      f.includes(agentName) && 
      f.endsWith('.json') &&
      !f.includes('analysis')
    );
    
    if (agentFile) {
      return path.join(this.dataPath, agentFile);
    }
    
    return null;
  }

  /**
   * 格式化聊天记录为分析所需的文本
   * 匹配提示词输入说明格式：【用户】+【时间】+【主题】+【内容】
   */
  /**
   * 格式化聊天记录为分析文本
   * 限制总长度以避免超出模型 token 限制
   */
  formatChatsForAnalysis(chats, maxChars = 150000) {
    if (!chats || !Array.isArray(chats) || chats.length === 0) {
      return '';
    }
    
    const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    const recentChats = chats.filter(chat => {
      if (!chat.time) return true;
      const chatTime = new Date(chat.time);
      return chatTime >= threeDaysAgo;
    });
    
    const chatsToUse = recentChats.length > 0 ? recentChats : chats;
    
    if (recentChats.length > 0 && recentChats.length < chats.length) {
      console.log(`[分析限制] 共 ${chats.length} 个话题，仅取近3天的 ${recentChats.length} 个话题`);
    }
    
    let formattedText = '';
    let totalChars = 0;
    let topicCount = 0;
    let truncated = false;
    
    for (let chatIndex = 0; chatIndex < chatsToUse.length; chatIndex++) {
      if (truncated) break;
      
      const chat = chatsToUse[chatIndex];
      const topic = chat.topic || '无主题';
      const time = chat.time || '未知时间';
      
      let topicText = `【用户】青少年用户\n`;
      topicText += `【时间】${time}\n`;
      topicText += `【主题】${topic}\n`;
      topicText += `【内容】\n`;
      
      let topicMsgs = '';
      if (chat.conversations && Array.isArray(chat.conversations)) {
        for (const conv of chat.conversations) {
          if (conv.messages && Array.isArray(conv.messages)) {
            for (const msg of conv.messages) {
              const role = msg.role === 'AI' ? 'AI' : '用户';
              const content = msg.content.length > 500 ? msg.content.substring(0, 500) + '...' : msg.content;
              topicMsgs += `${role}: ${content}\n`;
            }
          }
        }
      }
      
      topicText += topicMsgs;
      
      if (totalChars + topicText.length > maxChars) {
        const remaining = maxChars - totalChars;
        if (remaining > 100) {
          topicText = topicText.substring(0, remaining) + '\n...(内容已截断)';
          truncated = true;
        } else {
          break;
        }
      }
      
      if (topicCount > 0) {
        formattedText += '\n---\n\n';
      }
      formattedText += topicText;
      totalChars += topicText.length + (topicCount > 0 ? 7 : 0);
      topicCount++;
    }
    
    if (truncated || topicCount < chatsToUse.length) {
      formattedText += '\n\n[注: 由于内容过长，仅展示前' + topicCount + '个话题的部分内容]';
      console.log(`[分析限制] 格式化后共 ${topicCount} 个话题，总字符: ${totalChars}，已限制在 ${maxChars} 以内`);
    }
    
    return formattedText.trim();
  }

  /**
   * 执行心理分析
   */
  async analyze(agentName) {
    try {
      console.log(`开始分析 ${agentName} 的聊天记录...`);
      
      const agentId = this.getAgentIdByName(agentName);
      console.log('Agent ID:', agentId || '未找到');
      
      if (agentId) {
        const checkResult = this.checkIfNeedReanalyze(agentId, agentName);
        
        if (!checkResult.needReanalyze) {
          console.log(`[智能缓存] 使用数据库缓存的分析结果`);
          const dbResult = analysisDAO.getLatestByAgent(agentId, 'psychology');
          if (dbResult) {
            let analysis;
            try {
              analysis = typeof dbResult.result === 'string' 
                ? JSON.parse(dbResult.result) 
                : dbResult.result;
            } catch (parseError) {
              console.error('解析数据库分析结果失败:', parseError.message);
              analysis = dbResult.result;
            }
            
            this.cacheAnalysis(agentName, analysis);
            
            const dateRange = RecordDAO.getDateRange(agentId);
            const lastMessageTime = dateRange ? dateRange.last_message : null;
            
            return {
              success: true,
              analysis: analysis,
              fromCache: true,
              fromDatabase: true,
              analyzedAt: dbResult.analyzed_at,
              cacheReason: checkResult.reason,
              lastMessageTime: lastMessageTime
            };
          }
        } else {
          console.log(`[智能缓存] 需要重新分析，原因: ${checkResult.reason}`);
        }
      }
      
      const cachedAnalysis = this.getCachedAnalysis(agentName);
      if (cachedAnalysis) {
        console.log(`使用内存缓存的分析结果`);
        return {
          success: true,
          analysis: cachedAnalysis,
          fromCache: true
        };
      }
      
      let chats = null;
      let dataSource = 'database';
      
      if (agentId) {
        chats = this.getChatsFromDatabase(agentId);
        if (chats && chats.length > 0) {
          console.log(`从数据库读取到 ${chats.length} 个话题的聊天记录`);
          
          const dateRange = RecordDAO.getDateRange(agentId);
          const lastMessageTime = dateRange ? dateRange.last_message : null;
          const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
          const hasRecentData = lastMessageTime && new Date(lastMessageTime) >= new Date(threeDaysAgo);
          
          if (!hasRecentData) {
            console.log('[分析] 最近三天没有新聊天记录，但有历史记录，分析历史数据');
            this.hasRecentData = false;
          }
        } else {
          console.log('[自动同步] 本地数据库没有聊天记录，尝试从小智平台同步...');
          
          try {
            const { syncService } = require('./sync-service');
            
            const sessionCheck = await this.checkSessionValid();
            if (!sessionCheck.valid) {
              console.log('[自动同步] 会话已过期，无法同步');
              return {
                success: false,
                error: '没有聊天记录。会话已过期，请等待系统自动重新登录后重试。'
              };
            }
            
            console.log(`[自动同步] 开始同步 ${agentName} 的聊天记录...`);
            const syncResult = await syncService.syncAgent(agentId, agentName);
            
            if (syncResult.success && syncResult.recordsCount > 0) {
              console.log(`[自动同步] 同步成功: ${syncResult.recordsCount} 条消息`);
              chats = this.getChatsFromDatabase(agentId);
              dataSource = 'database';
            } else if (syncResult.success) {
              console.log(`[自动同步] 同步完成，但没有找到聊天记录`);
              return {
                success: false,
                error: '没有聊天记录。该智能体在小智平台上暂无聊天记录。'
              };
            } else {
              console.log(`[自动同步] 同步失败: ${syncResult.error}`);
              return {
                success: false,
                error: `同步失败: ${syncResult.error}`
              };
            }
          } catch (syncError) {
            console.error('[自动同步] 同步失败:', syncError.message);
            return {
              success: false,
              error: `同步聊天记录失败: ${syncError.message}`
            };
          }
        }
      } else {
        console.log('未找到 agent id，尝试从文件读取...');
        dataSource = 'file';
      }
      
      // 降级方案：从文件读取
      if (!chats || chats.length === 0) {
        const chatFile = this.findAgentChatFile(agentName);
        
        if (chatFile) {
          console.log('找到聊天记录文件:', chatFile);
          try {
            const fileChats = JSON.parse(fs.readFileSync(chatFile, 'utf8'));
            if (fileChats && Array.isArray(fileChats) && fileChats.length > 0) {
              chats = fileChats;
              dataSource = 'file';
              console.log(`从文件读取到 ${chats.length} 个话题的聊天记录`);
            }
          } catch (fileError) {
            console.error('读取聊天记录文件失败:', fileError.message);
          }
        }
      }
      
      // 如果还是没有聊天记录，尝试从缓存或实时获取
      if (!chats || chats.length === 0) {
        console.log(`${agentName} 的聊天记录为空，尝试从缓存或实时获取...`);
        
        // 尝试从内存缓存获取
        const cachedChats = this.getCachedChats(agentName);
        if (cachedChats) {
          console.log(`使用缓存的聊天记录，话题数：${cachedChats.length}`);
          const formattedChats = this.formatChatsForAnalysis(cachedChats);
          return this.performAnalysis(formattedChats, agentName, agentId);
        }
        
        // 尝试实时获取（不保存文件，直接分析）
        try {
          console.log('尝试实时获取聊天记录...');
          const { GetChatsService } = require('./get-chats-service');
          const chatsService = new GetChatsService();
          
          // 初始化浏览器
          await chatsService.initBrowser();
          
          // 恢复会话
          const sessionRestored = await chatsService.restoreSession();
          if (!sessionRestored) {
            await chatsService.close();
            return {
              success: false,
              error: '会话已过期，无法获取聊天记录。请等待系统自动重新登录或稍后重试。'
            };
          }
          
          // 获取聊天记录（不保存文件）
          const extractedChats = await chatsService.getAgentChatsInMemory(agentName);
          await chatsService.close();
          
          if (!extractedChats || extractedChats.length === 0) {
            return {
              success: false,
              error: '该智能体暂无聊天数据，无法进行心理分析'
            };
          }
          
          // 缓存聊天记录
          this.cacheChats(agentName, extractedChats);
          
          // 格式化并分析
          const formattedChats = this.formatChatsForAnalysis(extractedChats);
          return this.performAnalysis(formattedChats, agentName, agentId);
          
        } catch (fetchError) {
          console.error('实时获取聊天记录失败:', fetchError.message);
          return {
            success: false,
            error: '获取聊天记录失败：' + fetchError.message
          };
        }
      }
      
      // 格式化聊天记录
      const formattedChats = this.formatChatsForAnalysis(chats);
      
      if (!formattedChats) {
        return {
          success: false,
          error: '聊天记录格式异常'
        };
      }
      
      console.log(`聊天记录格式化完成（数据源: ${dataSource}），长度:`, formattedChats.length);
      
      const result = await this.performAnalysis(formattedChats, agentName, agentId);
      
      if (result.success && agentId) {
        const dateRange = RecordDAO.getDateRange(agentId);
        result.lastMessageTime = dateRange ? dateRange.last_message : null;
      }
      
      if (this.hasRecentData === false) {
        result.noRecentData = true;
        this.hasRecentData = true;
      }
      
      return result;
      
    } catch (error) {
      console.error('心理分析失败:', error.message);
      return {
        success: false,
        error: '心理分析失败：' + error.message
      };
    }
  }

  /**
   * 从数据库获取分析结果（供前端读取）
   */
  async getAnalysisFromDatabase(agentName, forceRefresh = false) {
    try {
      console.log(`从数据库获取 ${agentName} 的分析结果...`);
      
      const agentId = this.getAgentIdByName(agentName);
      
      if (forceRefresh) {
        console.log(`[智能缓存] 强制刷新，清除缓存`);
        this.clearCache(agentName);
        return await this.analyze(agentName);
      }
      
      if (agentId) {
        const checkResult = this.checkIfNeedReanalyze(agentId, agentName);
        
        if (checkResult.needReanalyze) {
          console.log(`[智能缓存] 检测到新数据，重新分析`);
          return await this.analyze(agentName);
        }
        
        console.log(`[智能缓存] 没有新数据，使用缓存结果`);
        
        const dbResult = analysisDAO.getLatestByAgent(agentId, 'psychology');
        if (dbResult) {
          let analysis;
          try {
            analysis = typeof dbResult.result === 'string' 
              ? JSON.parse(dbResult.result) 
              : dbResult.result;
          } catch (parseError) {
            console.error('解析数据库分析结果失败:', parseError.message);
            analysis = dbResult.result;
          }
          
          this.cacheAnalysis(agentName, analysis);
          
          const syncLogDAO = require('./database/sync-log-dao');
          const lastSync = syncLogDAO.getLatestSuccessful('full_sync');
          
          const dateRange = RecordDAO.getDateRange(agentId);
          const lastMessageTime = dateRange ? dateRange.last_message : null;
          
          const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
          const noRecentData = !lastMessageTime || new Date(lastMessageTime) < threeDaysAgo;
          
          return {
            success: true,
            analysis: analysis,
            dataSource: 'database',
            analyzedAt: dbResult.analyzed_at,
            fromCache: true,
            syncTime: lastSync ? lastSync.completed_at : null,
            cacheReason: checkResult.reason,
            lastMessageTime: lastMessageTime,
            noRecentData: noRecentData
          };
        }
      }
      
      const cachedAnalysis = this.getCachedAnalysis(agentName);
      if (cachedAnalysis) {
        console.log(`使用内存缓存的分析结果`);
        return {
          success: true,
          analysis: cachedAnalysis,
          dataSource: 'cache',
          fromCache: true,
          analyzedAt: new Date().toISOString()
        };
      }
      
      const latestPath = path.join(this.analysisPath, `${agentName}_latest.json`);
      
      if (fs.existsSync(latestPath)) {
        try {
          const data = JSON.parse(fs.readFileSync(latestPath, 'utf8'));
          
          this.cacheAnalysis(agentName, data.analysis);
          
          return {
            success: true,
            analysis: data.analysis,
            dataSource: 'file',
            analyzedAt: data.analyzedAt,
            fromCache: false,
            syncTime: null
          };
        } catch (error) {
          console.error('读取分析结果文件失败:', error.message);
        }
      }
      
      return {
        success: false,
        error: '未找到分析结果，请先进行心理分析'
      };
      
    } catch (error) {
      console.error('获取分析结果失败:', error.message);
      return {
        success: false,
        error: '获取分析结果失败：' + error.message
      };
    }
  }

  /**
   * 获取最新的分析结果
   */
  getLatestAnalysis(agentName) {
    // 首先检查缓存
    const cachedAnalysis = this.getCachedAnalysis(agentName);
    if (cachedAnalysis) {
      return {
        success: true,
        analysis: cachedAnalysis,
        fromCache: true
      };
    }
    
    // 获取 agent id
    const agentId = this.getAgentIdByName(agentName);
    
    // 尝试从数据库读取
    if (agentId) {
      try {
        const dbResult = analysisDAO.getLatestByAgent(agentId, 'psychology');
        if (dbResult) {
          let analysis;
          try {
            analysis = typeof dbResult.result === 'string' 
              ? JSON.parse(dbResult.result) 
              : dbResult.result;
          } catch (parseError) {
            console.error('解析数据库分析结果失败:', parseError.message);
            analysis = dbResult.result;
          }
          
          // 缓存分析结果
          this.cacheAnalysis(agentName, analysis);
          
          return {
            success: true,
            analysis: analysis,
            analyzedAt: dbResult.analyzed_at,
            fromDatabase: true
          };
        }
      } catch (dbError) {
        console.error('从数据库读取分析结果失败:', dbError.message);
      }
    }
    
    // 降级方案：从文件读取
    const latestPath = path.join(this.analysisPath, `analysis-${agentName}-latest.json`);
    
    if (fs.existsSync(latestPath)) {
      try {
        const data = JSON.parse(fs.readFileSync(latestPath, 'utf8'));
        
        // 缓存分析结果
        this.cacheAnalysis(agentName, data.analysis);
        
        return {
          success: true,
          analysis: data.analysis,
          analyzedAt: data.analyzedAt,
          fromFile: true
        };
      } catch (error) {
        console.error('读取分析结果文件失败:', error.message);
      }
    }
    
    return {
      success: false,
      error: '未找到分析结果'
    };
  }
}

// 导出单例
const psychologyAnalyzeService = new PsychologyAnalyzeService();

module.exports = {
  PsychologyAnalyzeService,
  psychologyAnalyzeService
};
