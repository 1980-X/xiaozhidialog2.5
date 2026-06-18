const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  console.log('=== 调试 agent3 聊天页面结构 ===\n');
  
  const browser = await puppeteer.launch({
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
    defaultViewport: { width: 1920, height: 1080 }
  });
  
  const page = await browser.newPage();
  
  // 恢复会话
  const sessionPath = path.join(__dirname, 'session', 'session.json');
  const sessionData = JSON.parse(fs.readFileSync(sessionPath, 'utf8'));
  
  console.log('恢复会话...');
  await page.setCookie(...sessionData.cookies);
  
  await page.goto('https://xiaozhi.me/console/agents/3/chats', {
    waitUntil: 'domcontentloaded',
    timeout: 30000
  });
  
  await sleep(8000);
  
  console.log('当前 URL:', page.url());
  
  console.log('\n1. 查找聊天列表元素...');
  const listStructure = await page.evaluate(() => {
    const results = {
      antListItem: document.querySelectorAll('.ant-list-item').length,
      chatList: document.querySelectorAll('.chat-list, .chat-list-item, .conversation-item').length,
      allLists: document.querySelectorAll('ul, ol').length,
      allButtons: document.querySelectorAll('button, [role="button"]').length
    };
    
    // 查找所有可能的聊天列表容器
    const containers = [];
    const allDivs = document.querySelectorAll('div');
    for (const div of allDivs) {
      const className = div.className || '';
      if (className.includes('chat') || className.includes('list') || className.includes('conversation')) {
        const rect = div.getBoundingClientRect();
        if (rect.width > 100 && rect.height > 100) {
          containers.push({
            className: className.substring(0, 100),
            children: div.children.length,
            text: div.textContent?.substring(0, 100)
          });
        }
      }
    }
    
    results.containers = containers.slice(0, 10);
    
    return results;
  });
  
  console.log('页面结构:', listStructure);
  
  console.log('\n2. 查找所有可见的文本内容...');
  const pageText = await page.evaluate(() => {
    const bodyText = document.body.innerText;
    const lines = bodyText.split('\n').filter(line => line.trim().length > 0);
    return lines.slice(0, 50);
  });
  
  console.log('页面文本前 50 行:');
  pageText.forEach((line, i) => {
    console.log(`  [${i}] ${line.substring(0, 100)}`);
  });
  
  console.log('\n3. 截图...');
  await page.screenshot({ path: 'agent3-chats-page.png', fullPage: true });
  console.log('截图已保存：agent3-chats-page.png');
  
  console.log('\n4. 查找所有可能的聊天标题...');
  const chatTitles = await page.evaluate(() => {
    const allElements = document.querySelectorAll('*');
    const titles = [];
    
    for (const el of allElements) {
      const text = el.textContent?.trim() || '';
      const rect = el.getBoundingClientRect();
      
      // 查找包含中文字符且长度适中的文本
      if (text.length > 5 && text.length < 100 && /[\u4e00-\u9fa5]/.test(text)) {
        const style = window.getComputedStyle(el);
        const fontSize = parseFloat(style.fontSize);
        
        if (fontSize >= 12 && fontSize <= 18 && rect.width > 100 && rect.height > 20) {
          titles.push({
            text: text.substring(0, 80),
            tag: el.tagName,
            className: el.className?.substring(0, 80),
            size: `${Math.round(rect.width)}x${Math.round(rect.height)}`
          });
        }
      }
    }
    
    return titles.slice(0, 20);
  });
  
  console.log('可能的聊天标题:');
  chatTitles.forEach((title, i) => {
    console.log(`  [${i}] "${title.text}" (${title.tag} ${title.size})`);
  });
  
  await browser.close();
  console.log('\n=== 调试完成 ===');
  
  process.exit(0);
})();
