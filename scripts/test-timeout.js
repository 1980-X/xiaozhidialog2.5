const { siliconFlowClient } = require('./siliconflow.js');

(async () => {
  console.log('=== 测试大模型 API 超时设置 ===\n');
  
  console.log('当前超时设置：300 秒（300000 毫秒）');
  console.log('axios client timeout:', siliconFlowClient.client.defaults.timeout);
  
  console.log('\n1. 测试验证码识别模型（Qwen/Qwen2-VL-72B-Instruct）...');
  try {
    const response1 = await siliconFlowClient.chat({
      model: 'Qwen/Qwen2-VL-72B-Instruct',
      messages: [{
        role: 'user',
        content: [{
          type: 'text',
          text: '请回复"验证码识别测试成功"'
        }]
      }],
      maxTokens: 20,
      temperature: 0.1
    });
    console.log('✓ 验证码识别模型测试成功:', response1);
  } catch (error) {
    console.log('✗ 验证码识别模型测试失败:', error.message);
  }
  
  console.log('\n2. 测试心理分析模型（Qwen/Qwen3.5-9B）...');
  try {
    const response2 = await siliconFlowClient.chat({
      model: 'Qwen/Qwen3.5-9B',
      messages: [
        { role: 'system', content: '你是一个心理分析专家。' },
        { role: 'user', content: '请回复"心理分析测试成功"' }
      ],
      maxTokens: 50,
      temperature: 0.7
    });
    console.log('✓ 心理分析模型测试成功:', response2);
  } catch (error) {
    console.log('✗ 心理分析模型测试失败:', error.message);
  }
  
  console.log('\n=== 测试完成 ===');
  console.log('超时设置已更新为 300 秒，可以应对网络延迟问题。');
  
  process.exit(0);
})();
