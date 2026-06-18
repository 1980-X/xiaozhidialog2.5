const { GetChatsService } = require('./get-chats-service.js');
const { PsychologyAnalyzeService } = require('./psychology-analyze.js');

(async () => {
  console.log('=== 测试完整的心理分析流程 ===\n');
  
  const chatsService = new GetChatsService();
  const analyzeService = new PsychologyAnalyzeService();
  
  console.log('1. 获取 agent3 的聊天记录...');
  const topics = await chatsService.getAgentChatsInMemory('agent3');
  
  if (!topics || topics.length === 0) {
    console.log('未获取到聊天记录');
    await chatsService.close();
    process.exit(1);
  }
  
  console.log(`获取到 ${topics.length} 个话题`);
  
  console.log('\n2. 格式化聊天记录...');
  const formattedChats = topics.map(topic => {
    const messages = topic.conversations?.[0]?.messages || [];
    return messages.map(msg => `${msg.role}: ${msg.content}`).join('\n');
  }).filter(chat => chat.length > 0);
  
  console.log(`格式化后聊天条数：${formattedChats.length}`);
  
  const allChatsText = formattedChats.join('\n\n---\n\n');
  console.log(`\n聊天记录总长度：${allChatsText.length} 字符`);
  
  console.log('\n3. 进行心理分析...');
  const analysisResult = await analyzeService.analyze('agent3');
  
  if (analysisResult && analysisResult.success) {
    console.log('\n✓ 心理分析成功！');
    console.log('\n分析结果:');
    console.log(analysisResult.analysis);
  } else {
    console.log('\n✗ 心理分析失败');
    console.log('错误:', analysisResult?.error);
  }
  
  await chatsService.close();
  console.log('\n=== 测试完成 ===');
  
  process.exit(0);
})();
