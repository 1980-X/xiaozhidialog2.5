const { GetChatsService } = require('./get-chats-service.js');

(async () => {
  console.log('=== 测试获取 agent3 聊天记录 ===\n');
  
  const service = new GetChatsService();
  
  console.log('开始获取 agent3 的聊天记录（内存模式）...');
  const topics = await service.getAgentChatsInMemory('agent3');
  
  if (topics && topics.length > 0) {
    console.log(`\n获取成功！找到 ${topics.length} 个话题:`);
    topics.forEach((topic, i) => {
      console.log(`  [${i + 1}] ${topic.topic}`);
      console.log(`      时间：${topic.time}`);
      if (topic.conversations && topic.conversations.length > 0) {
        const msgCount = topic.conversations[0].messages?.length || 0;
        console.log(`      消息数：${msgCount}`);
        if (msgCount > 0) {
          const firstMsg = topic.conversations[0].messages[0];
          console.log(`      第一条：[${firstMsg.role}] ${firstMsg.content.substring(0, 50)}...`);
        }
      }
    });
    
    console.log('\n格式化聊天记录用于分析...');
    const formattedChats = topics.map(topic => {
      const messages = topic.conversations?.[0]?.messages || [];
      return messages.map(msg => `${msg.role}: ${msg.content}`).join('\n');
    }).filter(chat => chat.length > 0);
    
    console.log(`\n格式化后聊天条数：${formattedChats.length}`);
    console.log('\n示例聊天记录:');
    console.log(formattedChats[0]?.substring(0, 500) + '...');
  } else {
    console.log('未获取到聊天记录');
  }
  
  await service.close();
  console.log('\n=== 测试完成 ===');
  
  process.exit(0);
})();
