const fs = require('fs');
const path = require('path');
const { siliconFlowClient, PSYCHOLOGY_MODEL } = require('./siliconflow.js');

class PsychologyChatService {
  constructor() {
    this.dataPath = path.join(__dirname, 'data');
    this.sessionPath = path.join(__dirname, 'sessions');
    this.ragPath = path.join(__dirname, 'doc', 'RAG.txt');
    
    this.ragKnowledge = this.loadRAGKnowledge();
    
    if (!fs.existsSync(this.sessionPath)) {
      fs.mkdirSync(this.sessionPath, { recursive: true });
    }
  }

  loadRAGKnowledge() {
    if (fs.existsSync(this.ragPath)) {
      try {
        const content = fs.readFileSync(this.ragPath, 'utf8');
        console.log('RAG 知识库加载成功，长度:', content.length);
        return content;
      } catch (error) {
        console.error('加载 RAG 知识库失败:', error.message);
      }
    }
    return '';
  }

  getLatestAnalysis(agentName) {
    try {
      const analysisDAO = require('./database/analysis-dao');
      const agentDAO = require('./database/agent-dao');
      
      const agents = agentDAO.findByName(agentName);
      if (!agents || agents.length === 0) {
        return null;
      }
      
      const agentId = agents[0].agent_id;
      const latestAnalysis = analysisDAO.getLatestByAgent(agentId, 'psychology');
      
      if (!latestAnalysis) {
        return null;
      }
      
      let analysis;
      try {
        analysis = typeof latestAnalysis.result === 'string' 
          ? JSON.parse(latestAnalysis.result) 
          : latestAnalysis.result;
      } catch (parseError) {
        console.error('解析分析结果失败:', parseError.message);
        return null;
      }
      
      return analysis;
    } catch (error) {
      console.error('获取最新分析失败:', error.message);
      return null;
    }
  }

  tryAnswerFromRAG(message) {
    if (!this.ragKnowledge) return null;
    
    const msg = message.trim();
    
    const qaBlocks = this.parseRAGBlocks();
    
    let bestMatch = null;
    let bestScore = 0;
    
    for (const block of qaBlocks) {
      const score = this.calculateMatchScore(msg, block);
      if (score > bestScore) {
        bestScore = score;
        bestMatch = block;
      }
    }
    
    if (bestMatch && bestScore >= 2) {
      return bestMatch.answer;
    }
    
    return null;
  }

  parseRAGBlocks() {
    if (this._ragBlocksCache) return this._ragBlocksCache;
    
    const blocks = [];
    const sections = this.ragKnowledge.split(/^(?=### )/m);
    
    for (const section of sections) {
      const typeMatch = section.match(/【问题类型】(\S+)/);
      const keywordMatch = section.match(/【关键词】([^\n]+)/);
      const qMatch = section.match(/Q:\s*(.+)/);
      const aMatch = section.match(/A:\s*([\s\S]*?)(?=```|$)/);
      
      if (typeMatch && aMatch) {
        const typeKeywords = typeMatch[1].split(/[|｜]/).map(k => k.trim()).filter(k => k);
        const searchKeywords = keywordMatch 
          ? keywordMatch[1].split(/[、,，]/).map(k => k.trim()).filter(k => k)
          : [];
        const questionText = qMatch ? qMatch[1].trim() : '';
        
        let answer = aMatch[1]
          .replace(/```/g, '')
          .replace(/\[([^\]]*)\]/g, '$1')
          .trim();
        
        blocks.push({
          typeKeywords,
          searchKeywords,
          questionText,
          answer,
          fullSection: section
        });
      }
    }
    
    this._ragBlocksCache = blocks;
    return blocks;
  }

  calculateMatchScore(message, block) {
    let score = 0;
    const msg = message.toLowerCase();
    
    for (const kw of block.searchKeywords) {
      if (msg.includes(kw.toLowerCase())) {
        score += 3;
      }
    }
    
    for (const kw of block.typeKeywords) {
      if (msg.includes(kw.toLowerCase())) {
        score += 4;
      }
    }
    
    if (block.questionText) {
      const qWords = block.questionText.replace(/[？?！!。，,、\[\]]/g, ' ').split(/\s+/).filter(w => w.length > 1);
      for (const w of qWords) {
        if (msg.includes(w.toLowerCase())) {
          score += 2;
        }
      }
    }
    
    const companyNames = ['中科心智', '中科心开', 'caspsyai'];
    for (const name of companyNames) {
      if (msg.includes(name.toLowerCase())) {
        if (block.fullSection.includes(name) || block.answer.includes(name)) {
          score += 5;
        }
      }
    }
    
    const serviceTerms = ['预约', '收费', '价格', '多少钱', '咨询形式', '咨询师', '靠谱', '有用', '效果', '适合', '免费', '资料', '自助', '区别', '怎么选', '保密', '隐私', '安全', '联系', '客服', '响应', '多久'];
    const msgHasServiceTerm = serviceTerms.some(t => msg.includes(t));
    if (msgHasServiceTerm) {
      if (block.typeKeywords.some(t => !['危机识别', '响应策略'].includes(t))) {
        score += 3;
      }
    }
    
    return score;
  }

  isNonReportQuestion(message) {
    const msg = message.toLowerCase().trim();
    const nonReportPatterns = [
      '公司', '中科心智', '中科心开', 'caspsyai',
      '预约', '收费', '价格', '多少钱', '优惠', '套餐', '付费', '费用',
      '咨询形式', '线上', '线下', '视频', '面对面',
      '咨询师资格', '专业背景', '认证', '靠谱',
      '隐私', '保密', '数据安全', '信息泄露',
      '有哪些服务', '服务内容', '能帮我什么',
      '有用吗', '有效果吗', '多久见效',
      '适合谁', '孩子能用吗', '未成年人', '年龄限制',
      '多久回复', '响应时间', '加急',
      '免费', '资料', '自助', '正念', '文章', '科普',
      '有什么区别', '选哪个', '初级', '资深',
      '怎么联系', '如何联系', '客服', '18577491884',
      '什么公司', '是谁', '成立',
      '如何预约', '怎么预约', '咨询步骤',
    ];
    return nonReportPatterns.some(p => msg.includes(p));
  }

  tryAnswerFromAnalysis(message, agentName) {
    const analysis = this.getLatestAnalysis(agentName);
    if (!analysis) {
      return null;
    }
    
    const msg = message.toLowerCase().trim();
    const riskLevel = analysis.riskLevel || '未知';
    const warningType = analysis.warningType || '无';
    const suggestion = analysis.suggestion || '';
    const riskEmoji = riskLevel === '高风险' ? '🔴' : riskLevel === '中风险' ? '🟡' : '🔵';
    
    if (msg.includes('风险') || msg.includes('危险') || msg.includes('等级')) {
      if (riskLevel === '高风险') {
        let answer = `⚠️当前评估为【${riskEmoji}高风险】`;
        if (warningType !== '无') answer += `，预警分类：${warningType}`;
        answer += '。请您高度重视，建议尽快寻求专业心理干预，我们随时陪伴您！热线：400-161-9995';
        return answer;
      } else if (riskLevel === '中风险') {
        let answer = `当前评估为【${riskEmoji}中风险】`;
        if (warningType !== '无') answer += `，预警分类：${warningType}`;
        answer += '。建议您多加关注，温和地了解对方状态，有需要随时联系我们！';
        return answer;
      } else {
        let answer = `当前评估为【${riskEmoji}低风险】`;
        if (warningType !== '无') answer += `，预警分类：${warningType}`;
        answer += '。暂无明显危机信号，建议持续关注，给予温暖的陪伴和鼓励！';
        return answer;
      }
    }
    
    if (msg.includes('干预') || msg.includes('介入') || msg.includes('处理') || msg.includes('怎么办') || msg.includes('如何办') || msg.includes('怎么做') || msg.includes('如何应对') || msg.includes('如何处理')) {
      if (riskLevel === '高风险') {
        return `您能及时关注到高风险信号，非常负责任！当前为${riskEmoji}高风险，建议24小时内专业介入。请拨打心理援助热线：400-161-9995（24小时），未成年人保护热线：12355，专业人员会帮助您！`;
      } else if (riskLevel === '中风险') {
        return `感谢您的关心！当前为${riskEmoji}中风险，建议您温和地与对方沟通，多倾听少评判，必要时引导寻求专业支持。热线：400-161-9995`;
      } else {
        return `请放心，当前为${riskEmoji}低风险。建议您保持日常关注，多鼓励对方表达情感，您的陪伴就是最好的支持！`;
      }
    }
    
    if (msg.includes('聊了什么') || msg.includes('主要聊') || msg.includes('话题') || msg.includes('最近')) {
      if (analysis.topicList && analysis.topicList.length > 0) {
        const topics = analysis.topicList.slice(0, 5).map(t => {
          return typeof t === 'string' ? t.replace(/^\d+\.\s*/, '') : (t.topic || String(t));
        }).join('；');
        return `近期主要话题：${topics}。当前风险等级：${riskEmoji}${riskLevel}，请您持续关注！`;
      }
      return `暂无近期话题记录。当前风险等级：${riskEmoji}${riskLevel}，我们会持续为您关注！`;
    }
    
    if (msg.includes('建议') || msg.includes('处置') || msg.includes('指导') || msg.includes('帮助') || msg.includes('关心') || msg.includes('开导')) {
      if (suggestion && suggestion !== '-' && suggestion !== '未查询到该用户近3天的对话记录，请确认用户名正确或稍后重试') {
        return `感谢您对TA的关心！${suggestion.substring(0, 80)}`;
      }
      if (riskLevel === '高风险') {
        return `当前为${riskEmoji}高风险，请您务必重视！建议立即联系专业心理咨询师，热线：400-161-9995，专业人员会给予您最好的帮助！`;
      } else if (riskLevel === '中风险') {
        return `您的关心很重要！当前为${riskEmoji}中风险，建议多倾听、少评判，温和地陪伴，必要时引导寻求专业帮助。`;
      }
      return `请放心，当前为${riskEmoji}低风险。您的关注和陪伴就是最好的支持，继续保持温暖的关怀！`;
    }
    
    if (msg.includes('自杀') || msg.includes('不想活') || msg.includes('活着没意思') || msg.includes('自伤') || msg.includes('伤害自己')) {
      return `⚠️这是严重的危机信号！请您务必重视，立即联系专业干预：全国心理援助热线400-161-9995（24小时），未成年人保护热线12355。当前风险：${riskEmoji}${riskLevel}，我们与您同在！`;
    }
    
    if (msg.includes('抑郁') || msg.includes('焦虑') || msg.includes('心理') || msg.includes('情绪')) {
      if (riskLevel === '高风险') {
        return `当前评估为${riskEmoji}高风险，请您高度重视！建议尽快寻求专业心理咨询，热线：400-161-9995，专业人员会温暖地帮助您！`;
      } else if (riskLevel === '中风险') {
        return `感谢您关注TA的心理状态！当前评估为${riskEmoji}中风险，建议关注情绪变化，多给予温暖陪伴，必要时引导专业咨询。`;
      }
      return `当前评估为${riskEmoji}低风险，请保持关注，多鼓励表达情感，您的温暖陪伴很有力量！`;
    }
    
    return null;
  }

  generateFallbackReply(message, agentName) {
    const analysis = this.getLatestAnalysis(agentName);
    if (!analysis) {
      return '暂无该用户的分析数据，请稍后重试，我们会持续为您关注！';
    }
    
    const riskLevel = analysis.riskLevel || '未知';
    const warningType = analysis.warningType || '无';
    const suggestion = analysis.suggestion || '';
    const riskEmoji = riskLevel === '高风险' ? '🔴' : riskLevel === '中风险' ? '🟡' : '🔵';
    
    const msg = message.toLowerCase().trim();
    
    if (msg.includes('具体') || msg.includes('细节') || msg.includes('原文') || msg.includes('聊天记录')) {
      return '受国家相关法律限制，无法披露对话细节内容，感谢您的理解！';
    }
    
    if (msg.includes('预测') || msg.includes('会不会')) {
      return '本系统仅基于近3天对话进行危机预警，不提供未来预测，但我们会持续为您关注！';
    }
    
    let reply = `当前风险等级：${riskEmoji}${riskLevel}`;
    if (warningType !== '无') reply += `，预警分类：${warningType}`;
    
    if (riskLevel === '高风险') {
      reply += '。请您高度重视！建议立即专业介入，全国心理援助热线：400-161-9995（24小时），我们与您同在！';
    } else if (riskLevel === '中风险') {
      reply += '。建议您密切关注，多给予温暖陪伴，必要时寻求专业支持';
    } else {
      reply += '。请放心，建议持续关注，您的陪伴就是最好的支持！';
    }
    
    if (suggestion && suggestion !== '-' && suggestion !== '未查询到该用户近3天的对话记录，请确认用户名正确或稍后重试') {
      reply += `。${suggestion.substring(0, 50)}`;
    }
    
    return reply.substring(0, 1500);
  }

  async chat({ message, agentName, conversationHistory = [] }) {
    try {
      console.log(`收到心理咨询消息：${message.substring(0, 50)}...`);
      
      const ragAnswer = this.tryAnswerFromRAG(message);
      if (ragAnswer) {
        console.log('从RAG知识库直接回复');
        return {
          success: true,
          reply: ragAnswer,
          isPsychologyRelated: true,
          source: 'rag'
        };
      }
      
      if (this.isNonReportQuestion(message)) {
        console.log('非报告类问题，跳过分析报告匹配，走API调用');
      } else {
        const directAnswer = this.tryAnswerFromAnalysis(message, agentName);
        if (directAnswer) {
          console.log('从分析报告直接回复:', directAnswer);
          return {
            success: true,
            reply: directAnswer,
            isPsychologyRelated: true,
            source: 'analysis'
          };
        }
      }
      
      const analysis = this.getLatestAnalysis(agentName);
      
      let userPrompt = '';
      
      if (analysis) {
        const riskLevel = analysis.riskLevel || '未知';
        const riskEmoji = riskLevel === '高风险' ? '🔴' : riskLevel === '中风险' ? '🟡' : '🔵';
        userPrompt += `【当前分析报告摘要】\n`;
        userPrompt += `风险等级：${riskEmoji}${riskLevel}\n`;
        if (analysis.warningType && analysis.warningType !== '无') {
          userPrompt += `预警分类：${analysis.warningType}\n`;
        }
        if (analysis.suggestion && analysis.suggestion !== '-') {
          userPrompt += `处置建议：${analysis.suggestion.substring(0, 150)}\n`;
        }
        if (analysis.topicList && analysis.topicList.length > 0) {
          const topics = analysis.topicList.slice(0, 3).map(t => {
            return typeof t === 'string' ? t : (t.topic || String(t));
          }).join('；');
          userPrompt += `近期主题：${topics}\n`;
        }
        userPrompt += '\n';
      }
      
      if (this.ragKnowledge) {
        const ragSnippet = this.extractRelevantRAG(message);
        if (ragSnippet) {
          userPrompt += `【参考知识】\n${ragSnippet}\n\n`;
        }
      }
      
      userPrompt += `【用户问题】${message}\n\n请基于参考知识和报告，用温暖专业的语气回复，回答要完整准确。`;
      
      const systemPrompt = `你是[中科心智]的AI心理咨询助手，专注青少年心理健康预警。

规则：
1. 优先基于参考知识（RAG知识库）回答问题，准确引用知识库内容
2. 如涉及心理风险，结合分析报告给出建议
3. 回答要完整，不要截断
4. 用温暖关怀的语气，先肯定用户的关心
5. 禁止披露对话细节（法律限制）
6. 高风险必须附带心理援助热线：400-161-9995
7. 禁止用"可能""也许""大概"进行风险升级
8. 不提供未来预测、性格分析

紧急联系方式：全国心理援助热线400-161-9995，未成年人保护热线12355
公司：中科心智，客服：18577491884，官网：www.caspsyai.cn`;

      console.log('调用硅基流动 API 进行心理咨询...');
      const messages = [
        { role: 'system', content: systemPrompt }
      ];
      
      if (conversationHistory && Array.isArray(conversationHistory) && conversationHistory.length > 0) {
        const recentHistory = conversationHistory.slice(-4);
        for (const msg of recentHistory) {
          if (msg.role === 'user' || msg.role === 'assistant') {
            messages.push({
              role: msg.role,
              content: msg.content || msg.reply || ''
            });
          }
        }
      }
      
      messages.push({ role: 'user', content: userPrompt });
      
      const reply = await siliconFlowClient.chat({
        model: PSYCHOLOGY_MODEL,
        messages,
        maxTokens: 1024,
        temperature: 0.5,
        enableThinking: false,
        timeout: 60000
      });
      
      console.log('心理咨询回复生成完成');
      
      return {
        success: true,
        reply,
        isPsychologyRelated: true
      };
      
    } catch (error) {
      console.error('心理咨询聊天失败:', error.message);
      
      const fallbackReply = this.generateFallbackReply(message, agentName);
      console.log('使用降级回复:', fallbackReply);
      return {
        success: true,
        reply: fallbackReply,
        isPsychologyRelated: true,
        source: 'fallback'
      };
    }
  }

  extractRelevantRAG(question) {
    if (!this.ragKnowledge) return '';
    
    const moduleKeywords = [
      { keywords: ['联系', '客服', '电话', '微信', '邮箱', '工作时间', '18577491884'], module: '联系方式' },
      { keywords: ['多久回复', '响应时间', '加急', '紧急联系', '15分钟'], module: '服务响应' },
      { keywords: ['预约', '咨询步骤', '第一次咨询', '流程', '如何开始'], module: '咨询流程' },
      { keywords: ['线上', '线下', '视频', '面对面', '地点', '咨询形式'], module: '咨询形式' },
      { keywords: ['咨询师资格', '专业背景', '认证', '经验', '靠谱吗', '资质'], module: '咨询师资质' },
      { keywords: ['公司介绍', '是谁', '成立', '中科心智'], module: '公司背景' },
      { keywords: ['隐私', '保密', '数据安全', '信息泄露', '合规', '加密'], module: '数据安全' },
      { keywords: ['有哪些服务', '服务内容', '能帮我什么', '项目', '智能预警', '专业咨询'], module: '服务类型' },
      { keywords: ['多少钱', '收费', '价格', '优惠', '学生价', '套餐', '299', '499', '799'], module: '价格说明' },
      { keywords: ['有什么区别', '选哪个', '初级和资深', '怎么选择'], module: '服务对比' },
      { keywords: ['有用吗', '有效果吗', '多久见效', '保证吗'], module: '效果疑问' },
      { keywords: ['适合谁', '孩子能用吗', '家长可以', '年龄限制', '未成年人', '12岁', '16岁', '18岁'], module: '适用人群' },
      { keywords: ['自杀', '不想活', '活着没意思', '结束一切', '再见世界', '活得太累', '想要消失'], module: '危机言论-自杀' },
      { keywords: ['自伤', '伤害自己', '割', '烫伤', '尖锐'], module: '危机言论-自伤' },
      { keywords: ['报复', '付出代价', '毁灭', '伤害他人'], module: '危机言论-伤人' },
      { keywords: ['没希望', '永远好不了', '活着没意义', '没有价值', '极端消极'], module: '危机言论-消极' },
      { keywords: ['识别', '信号', '特征', '危机言论'], module: '危机识别' },
      { keywords: ['干预', '应对', '处理', '怎么办', '如何', '响应策略', '话术', '回应'], module: '响应策略' },
      { keywords: ['免费', '资料', '文章', '视频', '测试', '自助', '正念', '科普'], module: '自助资源' },
      { keywords: ['抑郁', '情绪低落', '消极', '焦虑', '紧张', '害怕'], module: '危机识别' },
    ];
    
    const matchedModules = new Set();
    for (const mk of moduleKeywords) {
      for (const kw of mk.keywords) {
        if (question.includes(kw)) {
          matchedModules.add(mk.module);
          break;
        }
      }
    }
    
    if (matchedModules.size === 0) {
      matchedModules.add('响应策略');
      matchedModules.add('危机识别');
    }
    
    const sections = this.ragKnowledge.split(/^(?=## |### )/m);
    const relevantSections = [];
    let captured = 0;
    
    for (const section of sections) {
      if (captured >= 1500) break;
      
      for (const moduleName of matchedModules) {
        if (section.includes(moduleName) || this.sectionMatchesKeywords(section, matchedModules)) {
          relevantSections.push(section.trim());
          captured += section.length;
          break;
        }
      }
    }
    
    return relevantSections.join('\n\n');
  }

  sectionMatchesKeywords(section, matchedModules) {
    const sectionLower = section.toLowerCase();
    for (const moduleName of matchedModules) {
      const parts = moduleName.split('-');
      let allFound = true;
      for (const part of parts) {
        if (!sectionLower.includes(part.toLowerCase())) {
          allFound = false;
          break;
        }
      }
      if (allFound) return true;
    }
    return false;
  }

  cleanupSessions(maxAge = 24 * 60 * 60 * 1000) {
    try {
      const files = fs.readdirSync(this.sessionPath);
      const now = Date.now();
      
      files.forEach(file => {
        const filePath = path.join(this.sessionPath, file);
        const stats = fs.statSync(filePath);
        
        if (now - stats.mtimeMs > maxAge) {
          fs.unlinkSync(filePath);
          console.log('清理过期会话:', file);
        }
      });
    } catch (error) {
      console.error('清理会话失败:', error.message);
    }
  }
}

const psychologyChatService = new PsychologyChatService();

module.exports = {
  PsychologyChatService,
  psychologyChatService
};
