const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  console.log('=== 调试智能体名称提取 ===\n');
  
  const browser = await puppeteer.launch({
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
    defaultViewport: { width: 1920, height: 1080 }
  });
  
  const page = await browser.newPage();
  
  const sessionPath = path.join(__dirname, 'session', 'session.json');
  const sessionData = JSON.parse(fs.readFileSync(sessionPath, 'utf8'));
  
  console.log('恢复会话...');
  await page.setCookie(...sessionData.cookies);
  
  await page.goto('https://xiaozhi.me/console/agents', {
    waitUntil: 'domcontentloaded',
    timeout: 30000
  });
  
  await sleep(5000);
  
  console.log('获取智能体卡片文本...\n');
  
  const agents = await page.evaluate(() => {
    const allCards = document.querySelectorAll('.ant-card');
    const agentsList = [];
    
    for (const card of allCards) {
      const text = card.textContent || '';
      const href = card.querySelector('a')?.href || '';
      
      if (text.length > 5 && text.length < 200 && href.includes('/agents/')) {
        const agentIdMatch = href.match(/\/agents\/(\d+)/);
        const agentId = agentIdMatch ? agentIdMatch[1] : null;
        
        if (agentId) {
          // 测试不同的提取方法
          const method1 = text.trim().split(/\s+/)[0];
          const method2 = text.match(/^[\w\u4e00-\u9fa5]+/);
          const method3 = text.split('\n')[0].trim();
          
          agentsList.push({
            fullText: text.trim().substring(0, 100),
            method1: method1,
            method2: method2 ? method2[0] : null,
            method3: method3,
            id: agentId
          });
        }
      }
    }
    
    return agentsList;
  });
  
  console.log('智能体信息:');
  agents.forEach((agent, i) => {
    console.log(`\n[${i}] ID: ${agent.id}`);
    console.log(`    完整文本：${agent.fullText}`);
    console.log(`    方法 1（split）: ${agent.method1}`);
    console.log(`    方法 2（regex）: ${agent.method2}`);
    console.log(`    方法 3（第一行）: ${agent.method3}`);
  });
  
  await browser.close();
  console.log('\n=== 完成 ===');
  
  process.exit(0);
})();
