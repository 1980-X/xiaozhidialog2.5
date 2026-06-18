const axios = require('axios');
require('dotenv').config();
const { logger } = require('./logger');

const SILICONFLOW_API_KEY = process.env.SILICONFLOW_API_KEY;
const PSYCHOLOGY_MODEL = process.env.PSYCHOLOGY_MODEL || 'Qwen/Qwen3.5-9B';
const API_BASE_URL = 'https://api.siliconflow.cn/v1';

/**
 * 硅基流动 API 调用模块
 * 支持心理分析/对话模型调用
 */
class SiliconFlowClient {
  constructor() {
    if (!SILICONFLOW_API_KEY) {
      throw new Error('SILICONFLOW_API_KEY 环境变量未设置');
    }
    
    this.apiKey = SILICONFLOW_API_KEY;
    this.client = axios.create({
      baseURL: API_BASE_URL,
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      timeout: 300000 // 300 秒超时
    });
  }

  /**
   * 调用大模型进行对话
   * @param {string} model - 模型名称，如 'Qwen/Qwen3.5-9B'
   * @param {Array} messages - 消息数组，格式：[{role: 'user'|'assistant'|'system', content: '消息内容'}]
   * @param {number} maxTokens - 最大生成 token 数
   * @param {number} temperature - 温度参数（0-2）
   * @param {number} timeout - 超时时间（毫秒），默认 60000
   * @returns {Promise<string>} - 模型回复内容
   */
  async chat({
    model = PSYCHOLOGY_MODEL,
    messages = [],
    maxTokens = 2048,
    temperature = 0.7,
    enableThinking = undefined,
    timeout = 60000
  }) {
    try {
      logger.info('发送 API 请求', { model, messageCount: messages.length, timeout });
      
      const requestBody = {
        model,
        messages,
        max_tokens: maxTokens,
        temperature
      };
      
      if (enableThinking !== undefined) {
        requestBody.enable_thinking = enableThinking;
      }
      
      const response = await axios.post('/chat/completions', requestBody, {
        baseURL: API_BASE_URL,
        headers: {
          'Authorization': `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json'
        },
        timeout: timeout
      });

      logger.info('API 响应', { status: response.status });
      
      if (response.data.choices && response.data.choices.length > 0) {
        const choice = response.data.choices[0];
        let content = choice.message?.content || '';
        const reasoningContent = choice.message?.reasoning_content;
        
        logger.info('API 返回内容', { contentLength: content.length, hasReasoning: !!reasoningContent });
        
        // 如果 content 为空但有 reasoning_content，尝试从 reasoning_content 提取有用回复
        if (!content.trim() && reasoningContent && reasoningContent.trim().length > 0) {
          logger.warn('模型仅返回了思考内容，尝试从 reasoning_content 提取有效回复');
          
          // 清理思考内容，尝试提取最终结论
          const reasoningCleaned = reasoningContent
            .replace(/<think[\s\S]*?<\/think>/g, '')
            .replace(/<thinking[\s\S]*?<\/thinking>/g, '')
            .replace(/Thinking Process:[\s\S]*?(?=\n)/g, '')
            .trim();
          
          if (reasoningCleaned.length > 0) {
            content = reasoningCleaned;
            logger.info('从 reasoning_content 提取到有效回复', { contentLength: content.length });
          }
        }
        
        if (content && content.trim().length > 0) {
          return content;
        } else {
          logger.error('API 返回空内容', { content });
          if (reasoningContent && reasoningContent.trim().length > 0) {
            logger.warn('模型返回了思考内容但未输出正式内容，可能模型配置或prompt有问题');
          }
          throw new Error('模型未生成有效回复');
        }
      } else {
        logger.error('API 返回空选择', { data: response.data });
        throw new Error('API 返回空响应');
      }
    } catch (error) {
      if (error.response) {
        logger.error('硅基流动 API 错误', { status: error.response.status, data: error.response.data });
        throw new Error(`API 错误：${error.response.status} - ${JSON.stringify(error.response.data)}`);
      } else if (error.request) {
        logger.error('硅基流动 API 请求失败', { request: 'no response received' });
        throw new Error('API 请求失败，请检查网络连接');
      } else {
        logger.error('硅基流动 API 调用错误', { error: error.message });
        throw error;
      }
    }
  }

  /**
   * 测试 API 连接
   * @returns {Promise<boolean>} - 连接是否成功
   */
  async testConnection() {
    try {
      const response = await this.chat({
        model: PSYCHOLOGY_MODEL,
        messages: [{ role: 'user', content: '你好，请回复"连接成功"' }],
        maxTokens: 10
      });
      logger.info('硅基流动 API 连接测试成功', { response });
      return true;
    } catch (error) {
      logger.error('硅基流动 API 连接测试失败', { error: error.message });
      return false;
    }
  }
}

// 导出单例
const siliconFlowClient = new SiliconFlowClient();

module.exports = {
  SiliconFlowClient,
  siliconFlowClient,
  PSYCHOLOGY_MODEL
};
