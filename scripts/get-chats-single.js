const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  const agentName = process.argv[2];
  
  if (!agentName) {
    console.error('错误：请指定智能体名称，例如：node get-chats-single.js agent3');
    process.exit(1);
  }
  
  console.log(`=== 获取 ${agentName} 的聊天记录 ===\n`);
  
  const sessionPath = path.join(__dirname, 'session', 'session.json');
  const dataPath = path.join(__dirname, 'data');
  
  // 确保数据目录存在
  if (!fs.existsSync(dataPath)) {
    fs.mkdirSync(dataPath, { recursive: true });
  }
  
  try {
    // 检查会话文件是否存在
    if (!fs.existsSync(sessionPath)) {
      console.error('错误：会话文件不存在，请先登录');
      return;
    }
    
    // 加载会话信息
    const sessionData = JSON.parse(fs.readFileSync(sessionPath, 'utf8'));
    console.log(`使用 ${new Date(sessionData.savedAt).toLocaleString()} 保存的会话`);
    
    console.log('启动浏览器...');
    const browser = await puppeteer.launch({
      headless: 'new',
      args: ['--no-sandbox', '--disable-setuid-sandbox']
    });
    
    const page = await browser.newPage();
    
    // 恢复 cookies
    await page.setCookie(...sessionData.cookies);
    
    // 恢复 localStorage
    if (sessionData.localStorage) {
      await page.evaluate((localStorageData) => {
        for (const [key, value] of Object.entries(localStorageData)) {
          localStorage.setItem(key, value);
        }
      }, sessionData.localStorage);
      console.log('localStorage 恢复完成');
    }
    
    // 找到该智能体的 ID
    const agentsFile = path.join(__dirname, 'data', 'agents-cache.json');
    let agentId = null;
    
    if (fs.existsSync(agentsFile)) {
      const agents = JSON.parse(fs.readFileSync(agentsFile, 'utf8'));
      const agent = agents.find(a => a.name === agentName);
      if (agent) {
        agentId = agent.id;
        console.log(`找到 ${agentName} 的 ID: ${agentId}`);
      }
    }
    
    // 如果没有缓存，尝试从文件名推断
    if (!agentId) {
      const match = agentName.match(/agent(\d+)/);
      if (match) {
        const index = parseInt(match[1]);
        // 假设 agent1=1, agent2=2, agent3=3, agent4=1622373
        if (index === 4) {
          agentId = '1622373';
        } else {
          agentId = String(index);
        }
        console.log(`推断 ${agentName} 的 ID: ${agentId}`);
      }
    }
    
    if (!agentId) {
      console.error(`错误：无法确定 ${agentName} 的 ID`);
      await browser.close();
      return;
    }
    
    // 访问该智能体的聊天页面
    const agentUrl = `https://xiaozhi.me/console/agents/${agentId}/chats`;
    console.log(`访问页面：${agentUrl}`);
    
    await page.goto(agentUrl, {
      waitUntil: 'domcontentloaded',
      timeout: 30000
    });
    
    await sleep(8000); // 等待加载
    
    // 获取页面完整文本
    const fullText = await page.evaluate(() => document.body.innerText);
    const lines = fullText.split('\n').map(l => l.trim()).filter(l => l);
    
    console.log(`页面总行数：${lines.length}`);
    
    // 检查是否在登录页
    const currentUrl = page.url();
    if (currentUrl.includes('/login')) {
      console.error(`${agentName} 会话已过期，需要重新登录`);
      await browser.close();
      return;
    }
    
    // 从左侧聊天列表获取所有聊天主题
    const chatTopicsFromList = await page.evaluate(() => {
      const listItems = document.querySelectorAll('.ant-list-item');
      const topics = [];
      listItems.forEach((item, index) => {
        const text = item.textContent.trim();
        if (text && text.length > 0 && text.length < 100) {
          topics.push({
            index: index,
            topic: text,
            isSelected: item.classList.contains('selected')
          });
        }
      });
      return topics;
    });
    
    console.log(`从列表中获取到 ${chatTopicsFromList.length} 个聊天主题`);
    
    if (chatTopicsFromList.length === 0) {
      console.log(`${agentName} 没有聊天记录`);
      // 保存空文件
      const emptyData = {
        agent: agentName,
        extractedAt: new Date().toISOString(),
        topics: [],
        message: '该智能体没有聊天记录'
      };
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const emptyPath = path.join(dataPath, `${agentName}_${timestamp}.json`);
      fs.writeFileSync(emptyPath, JSON.stringify(emptyData, null, 2));
      console.log(`已保存空记录文件：${emptyPath}`);
      await browser.close();
      return;
    }
    
    // 提取聊天记录
    const extractedChats = [];
    const timeRegex = /\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}/;
    
    for (let t = 0; t < chatTopicsFromList.length; t++) {
      const chatTopic = chatTopicsFromList[t];
      console.log(`\n处理专题：${chatTopic.topic}`);
      
      // 如果当前不是这个聊天，点击它
      if (!chatTopic.isSelected) {
        await page.evaluate((index) => {
          const listItems = document.querySelectorAll('.ant-list-item');
          if (listItems[index]) {
            listItems[index].click();
          }
        }, t);
        await sleep(2000);
      }
      
      // 获取页面完整文本
      const pageFullText = await page.evaluate(() => document.body.innerText);
      const pageLines = pageFullText.split('\n').map(l => l.trim()).filter(l => l);
      
      // 查找主题位置
      const topicIndex = pageLines.findIndex(line => line === chatTopic.topic);
      
      if (topicIndex === -1) {
        console.log(`  未在页面中找到主题，跳过`);
        continue;
      }
      
      // 提取对话
      const chatLines = pageLines.slice(topicIndex);
      const conversation = {
        id: t + 1,
        time: '',
        messages: []
      };
      
      let pendingRole = null;
      let firstTimeFound = false;
      
      for (let i = 1; i < chatLines.length; i++) {
        const line = chatLines[i];
        
        // 跳过页脚
        if (line.includes('音频数据') || line.includes('© 2025') || 
            line.includes('粤 ICP') || line.includes('chenlan@') ||
            line.includes('扫码商务') || line.includes('网信算备')) {
          continue;
        }
        
        // 检查时间戳
        if (timeRegex.test(line)) {
          if (!firstTimeFound) {
            conversation.time = line;
            firstTimeFound = true;
          }
          continue;
        }
        
        // 检查角色标记
        if (line === 'User' || line === 'AI' || line === 'Tool') {
          pendingRole = line;
          continue;
        }
        
        // 添加消息
        if (line.length > 0 && line.length < 500) {
          const role = pendingRole || 'User';
          conversation.messages.push({
            role: role,
            content: line
          });
          pendingRole = null;
        }
      }
      
      if (conversation.messages.length > 0) {
        conversation.topic = chatTopic.topic;
        extractedChats.push(conversation);
        console.log(`  提取 ${conversation.messages.length} 条消息`);
      }
    }
    
    // 保存聊天记录
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const outputPath = path.join(dataPath, `${agentName}_${timestamp}.json`);
    
    const outputData = {
      agent: agentName,
      extractedAt: new Date().toISOString(),
      topics: extractedChats
    };
    
    fs.writeFileSync(outputPath, JSON.stringify(outputData, null, 2));
    console.log(`\n聊天记录已保存到：${outputPath}`);
    console.log(`共提取 ${extractedChats.length} 个话题`);
    
    // 更新 latest 文件
    const latestPath = path.join(dataPath, `${agentName}_latest.json`);
    fs.writeFileSync(latestPath, JSON.stringify(outputData, null, 2));
    console.log(`已更新 latest 文件：${latestPath}`);
    
    await browser.close();
    console.log('\n=== 完成 ===');
    
  } catch (error) {
    console.error('获取聊天记录失败:', error.message);
    process.exit(1);
  }
})();
