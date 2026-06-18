const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  console.log('=== 获取所有智能体的真实 ID ===\n');
  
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
  
  await page.goto('https://xiaozhi.me/console/agents', {
    waitUntil: 'domcontentloaded',
    timeout: 30000
  });
  
  await sleep(5000);
  
  console.log('获取智能体列表...');
  const agents = await page.evaluate(() => {
    const allCards = document.querySelectorAll('.ant-card');
    const agentsList = [];
    
    for (const card of allCards) {
      const text = card.textContent || '';
      const href = card.querySelector('a')?.href || '';
      
      // 查找包含智能体名称的卡片
      if (text.length > 5 && text.length < 200 && href.includes('/agents/')) {
        const agentIdMatch = href.match(/\/agents\/(\d+)/);
        const agentId = agentIdMatch ? agentIdMatch[1] : null;
        
        if (agentId) {
          const nameMatch = text.match(/agent\d+|智能体\d+/i);
          const name = nameMatch ? nameMatch[0] : text.trim().substring(0, 20);
          
          agentsList.push({
            name: name,
            id: agentId,
            url: href
          });
        }
      }
    }
    
    return agentsList;
  });
  
  console.log(`找到 ${agents.length} 个智能体:`);
  agents.forEach((agent, i) => {
    console.log(`  [${i}] ${agent.name} (ID: ${agent.id})`);
    console.log(`      URL: ${agent.url}`);
  });
  
  console.log('\n更新后的 ID 映射:');
  console.log(`this.agentIds = [${agents.map(a => `'${a.id}'`).join(', ')}];`);
  console.log(`this.agentNames = [${agents.map(a => `'${a.name}'`).join(', ')}];`);
  
  await browser.close();
  console.log('\n=== 完成 ===');
  
  process.exit(0);
})();
