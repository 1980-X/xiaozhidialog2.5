const fs = require('fs');
const path = require('path');
const axios = require('axios');

// 配置 LLM API
const LLM_API_KEY = process.env.SILICONFLOW_API_KEY || 'sk-oeahkdwxwwliphaigbckayozguawfpbsuzhnylxzluupyzrp';
const LLM_MODEL = 'Qwen/Qwen3.5-9B';
const LLM_ENDPOINT = 'https://api.siliconflow.cn/v1/chat/completions';

async function analyzeChatWithLLM(chat) {
  try {
    const response = await axios.post(LLM_ENDPOINT, {
      model: LLM_MODEL,
      messages: [
        {
          role: 'system',
          content: '你是一个青少年心理危机预警专家。请分析以下对话内容，识别是否存在心理危机迹象，并给出风险评估和建议。'
        },
        {
          role: 'user',
          content: `对话主题：${chat.topic}\n对话时间：${chat.time}\n对话内容：${chat.content}`
        }
      ],
      temperature: 0.7,
      max_tokens: 500
    }, {
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${LLM_API_KEY}`
      }
    });
    
    return response.data.choices[0].message.content;
  } catch (error) {
    console.error('LLM 分析失败:', error.message);
    return 'LLM 分析失败';
  }
}

(async () => {
  console.log('=== 处理聊天数据并进行 LLM 分析 ===\n');
  
  // 从命令行参数获取输入文件
  const inputFile = process.argv[2];
  
  const dataPath = path.join(__dirname, 'data');
  const analysisPath = path.join(__dirname, 'data', 'analysis');
  
  // 确保分析目录存在
  if (!fs.existsSync(analysisPath)) {
    fs.mkdirSync(analysisPath, { recursive: true });
  }
  
  try {
    // 确定输入文件
    let inputFilePath;
    if (inputFile) {
      inputFilePath = path.join(dataPath, inputFile);
      console.log(`使用指定的输入文件：${inputFile}`);
    } else {
      // 默认使用最新的 agent*_latest.json 文件
      if (fs.existsSync(dataPath)) {
        const files = fs.readdirSync(dataPath);
        const latestFile = files.find(f => f.endsWith('_latest.json') && f.startsWith('agent') && !f.includes('analysis'));
        if (latestFile) {
          inputFilePath = path.join(dataPath, latestFile);
          console.log(`使用最新的聊天记录文件：${latestFile}`);
        }
      }
    }
    
    // 检查输入文件是否存在
    if (!inputFilePath || !fs.existsSync(inputFilePath)) {
      console.error('错误：对话数据文件不存在，请先运行 get-chats.js 获取数据');
      return;
    }
    
    // 加载对话数据
    const dialogues = JSON.parse(fs.readFileSync(inputFilePath, 'utf8'));
    console.log(`加载了 ${dialogues.length} 条对话数据`);
    
    if (dialogues.length === 0) {
      console.log('没有对话数据需要分析');
      return;
    }
    
    // 分析每条对话
    console.log('\n=== 开始 LLM 分析 ===');
    
    const analysisResults = [];
    
    for (const chat of dialogues) {
      console.log(`\n分析对话 ${chat.id}：${chat.topic}`);
      const analysis = await analyzeChatWithLLM(chat);
      analysisResults.push({
        ...chat,
        analysis
      });
      console.log('分析完成');
    }
    
    // 保存分析结果
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const analysisFilePath = path.join(analysisPath, `analysis-${timestamp}.json`);
    fs.writeFileSync(analysisFilePath, JSON.stringify(analysisResults, null, 2));
    console.log(`\n分析结果已保存到 ${analysisFilePath}`);
    
    // 保存最新分析到固定文件
    const latestAnalysisPath = path.join(analysisPath, 'analysis-latest.json');
    fs.writeFileSync(latestAnalysisPath, JSON.stringify(analysisResults, null, 2));
    console.log('最新分析结果已保存到 analysis-latest.json');
    
    // 显示前 1 条分析结果
    if (analysisResults.length > 0) {
      console.log('\n第一条对话的分析结果:');
      console.log('主题:', analysisResults[0].topic);
      console.log('分析:', analysisResults[0].analysis.substring(0, 300), '...');
    }
    
    console.log('\n=== 分析完成 ===');
    
  } catch (error) {
    console.error('处理失败:', error.message);
  }
})();
