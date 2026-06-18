const { GetChatsService } = require('./get-chats-service.js');

(async () => {
  console.log('=== 检查聊天记录数据结构 ===\n');
  
  const service = new GetChatsService();
  
  const topics = await service.getAgentChatsInMemory('agent3');
  
  if (topics && topics.length > 0) {
    console.log(`获取到 ${topics.length} 个话题\n`);
    
    topics.forEach((topic, i) => {
      console.log(`话题 ${i + 1}:`);
      console.log('  Keys:', Object.keys(topic).join(', '));
      console.log('  topic:', topic.topic);
      console.log('  time:', topic.time);
      console.log('  conversations:', topic.conversations ? topic.conversations.length : 'undefined');
      
      if (topic.conversations && topic.conversations.length > 0) {
        console.log('  conversations[0]:', JSON.stringify(topic.conversations[0], null, 2).substring(0, 500));
      }
      
      console.log('  messages:', topic.messages ? topic.messages.length : 'undefined');
      if (topic.messages && topic.messages.length > 0) {
        console.log('  messages[0]:', JSON.stringify(topic.messages[0], null, 2));
      }
      
      console.log('');
    });
    
    // 测试格式化
    console.log('测试格式化方法 1 (使用 conversations):');
    const formatted1 = topics.map(topic => {
      const messages = topic.conversations?.[0]?.messages || [];
      return messages.map(msg => `${msg.role}: ${msg.content}`).join('\n');
    }).filter(chat => chat.length > 0);
    
    console.log(`格式化后条数：${formatted1.length}`);
    console.log('示例:', formatted1[0]?.substring(0, 300));
    
    console.log('\n测试格式化方法 2 (直接使用 topic):');
    const formatted2 = topics.map(topic => {
      const messages = topic.messages || [];
      return messages.map(msg => `${msg.role || msg.sender}: ${msg.content || msg.text}`).join('\n');
    }).filter(chat => chat.length > 0);
    
    console.log(`格式化后条数：${formatted2.length}`);
    console.log('示例:', formatted2[0]?.substring(0, 300));
  }
  
  await service.close();
  process.exit(0);
})();
