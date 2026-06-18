const { siliconFlowClient } = require('./siliconflow.js');

async function testSimpleChat() {
  console.log('=== 测试简单对话 ===\n');
  
  try {
    const result = await siliconFlowClient.chat({
      model: 'Qwen/Qwen3.5-9B',
      messages: [
        { role: 'user', content: '你好，请用中文简单介绍一下你自己。' }
      ],
      maxTokens: 200,
      temperature: 0.7
    });
    
    console.log('返回结果:', result);
    console.log('返回类型:', typeof result);
    console.log('返回长度:', result?.length);
  } catch (error) {
    console.error('测试失败:', error.message);
  }
}

testSimpleChat().catch(console.error);
