const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  console.log('=== 手动登录 - 保存会话信息 ===\n');
  
  const sessionPath = path.join(__dirname, 'session', 'session.json');
  const sessionDir = path.dirname(sessionPath);
  
  // 确保会话目录存在
  if (!fs.existsSync(sessionDir)) {
    fs.mkdirSync(sessionDir, { recursive: true });
  }
  
  try {
    console.log('启动浏览器...');
    const browser = await puppeteer.launch({
      headless: false,
      args: ['--no-sandbox', '--disable-setuid-sandbox']
    });
    
    const page = await browser.newPage();
    
    console.log('正在访问登录页面...');
    await page.goto('https://xiaozhi.me/login', {
      waitUntil: 'networkidle2',
      timeout: 30000
    });
    
    console.log('\n请在浏览器中完成以下操作：');
    console.log('1. 切换到"用户名"登录模式');
    console.log('2. 输入用户名：kaizz');
    console.log('3. 输入密码：123456');
    console.log('4. 输入验证码');
    console.log('5. 勾选协议');
    console.log('6. 点击登录按钮');
    console.log('7. 等待登录完成');
    console.log('\n登录完成后，按 Enter 键继续...');
    
    // 等待用户手动登录
    await new Promise(resolve => {
      process.stdin.once('data', resolve);
    });
    
    console.log('\n=== 登录完成，保存会话信息 ===');
    
    // 尝试从页面获取用户名
    const username = await page.evaluate(() => {
      // 尝试从多个可能的位置获取用户名
      const userElements = document.querySelectorAll('[class*="user"], [class*="name"], .ant-avatar, .user-name, .username');
      for (const el of userElements) {
        const text = el.textContent?.trim();
        if (text && text.length > 0 && text.length < 50) {
          return text;
        }
      }
      // 如果找不到，返回默认值
      return 'kaizz';
    });
    
    console.log('获取到用户名:', username);
    
    // 保存 cookies
    const cookies = await page.cookies();
    console.log(`保存 ${cookies.length} 个 cookies`);
    
    // 保存 localStorage
    const localStorage = await page.evaluate(() => {
      const items = {};
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        items[key] = localStorage.getItem(key);
      }
      return items;
    });
    console.log(`保存 ${Object.keys(localStorage).length} 个 localStorage 项`);
    
    // 保存会话信息
    const sessionData = {
      cookies,
      localStorage,
      username,
      savedAt: new Date().toISOString()
    };
    
    fs.writeFileSync(sessionPath, JSON.stringify(sessionData, null, 2));
    console.log('会话信息已保存到 session/session.json');
    console.log('登录用户名:', username);
    
    // 测试会话是否有效
    console.log('\n=== 测试会话有效性 ===');
    await page.goto('https://xiaozhi.me/console/agents/1622373/chats', {
      waitUntil: 'domcontentloaded',
      timeout: 30000
    });
    
    await sleep(3000);
    
    const currentUrl = page.url();
    console.log(`当前 URL: ${currentUrl}`);
    
    if (currentUrl.includes('/chats') && !currentUrl.includes('/login')) {
      console.log('✓ 会话有效，成功访问对话页面！');
      
      // 提取对话数据
      const dialogues = await page.evaluate(() => {
        const chatListItems = document.querySelectorAll('.ant-list-item');
        const results = [];
        
        chatListItems.forEach(item => {
          const topic = item.querySelector('.chat-topic')?.textContent.trim() || '';
          const time = item.querySelector('.chat-time')?.textContent.trim() || '';
          const content = item.querySelector('.chat-content')?.textContent.trim() || '';
          
          if (topic || time || content) {
            results.push({ topic, time, content });
          }
        });
        
        return results;
      });
      
      console.log(`\n提取到 ${dialogues.length} 条对话数据`);
      
      if (dialogues.length > 0) {
        console.log('✓ 数据获取成功！');
      } else {
        console.log('⚠ 未找到对话数据，可能页面结构不同');
      }
    } else {
      console.log('✗ 会话无效，无法访问对话页面');
    }
    
    console.log('\n=== 操作完成 ===');
    await browser.close();
    
  } catch (error) {
    console.error('操作失败:', error.message);
  }
})();
