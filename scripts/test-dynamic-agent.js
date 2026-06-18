const { GetChatsService } = require('./get-chats-service.js');

(async () => {
  console.log('=== 测试动态获取智能体 ID 并获取聊天记录 ===\n');
  
  const service = new GetChatsService();
  
  // 测试获取 agent3 的聊天记录
  const agentName = 'agent3';
  console.log(`请求获取 ${agentName} 的聊天记录...\n`);
  
  const topics = await service.getAgentChatsInMemory(agentName);
  
  if (topics && topics.length > 0) {
    console.log(`\n✓ 获取成功！找到 ${topics.length} 个话题:`);
    topics.forEach((topic, i) => {
      console.log(`  [${i + 1}] ${topic.topic}`);
      console.log(`      时间：${topic.time}`);
      if (topic.conversations && topic.conversations.length > 0) {
        const msgCount = topic.conversations[0].messages?.length || 0;
        console.log(`      消息数：${msgCount}`);
      }
    });
  } else {
    console.log('\n✗ 未获取到聊天记录');
  }
  
  await service.close();
  console.log('\n=== 测试完成 ===');
  
  process.exit(0);
})();
