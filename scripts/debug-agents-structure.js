const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  console.log('=== 调试智能体列表页面结构 ===\n');
  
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
  
  console.log('当前 URL:', page.url());
  
  console.log('\n1. 查找所有包含 agent 的链接...');
  const links = await page.evaluate(() => {
    const allLinks = document.querySelectorAll('a');
    const results = [];
    
    for (const link of allLinks) {
      const href = link.href || '';
      const text = link.textContent?.trim() || '';
      
      if (href.includes('/agents/') && text.length > 0) {
        const agentIdMatch = href.match(/\/agents\/(\d+)/);
        results.push({
          href: href,
          text: text.substring(0, 100),
          id: agentIdMatch ? agentIdMatch[1] : null
        });
      }
    }
    
    return results;
  });
  
  console.log('找到链接:', links.length);
  links.forEach((link, i) => {
    console.log(`  [${i}] ID: ${link.id} - "${link.text}"`);
    console.log(`      href: ${link.href}`);
  });
  
  console.log('\n2. 查找所有卡片状元素...');
  const cards = await page.evaluate(() => {
    const allDivs = document.querySelectorAll('div');
    const results = [];
    
    for (const div of allDivs) {
      const className = div.className || '';
      const text = div.textContent?.trim() || '';
      const rect = div.getBoundingClientRect();
      
      // 查找可能包含智能体信息的卡片
      if (rect.width > 200 && rect.height > 100 && text.length > 20 && text.length < 300) {
        if (className.includes('card') || className.includes('agent') || className.includes('item')) {
          const links = div.querySelectorAll('a');
          if (links.length > 0) {
            const firstLink = links[0];
            const href = firstLink.href;
            const agentIdMatch = href.match(/\/agents\/(\d+)/);
            
            results.push({
              className: className.substring(0, 100),
              text: text.substring(0, 150),
              href: href,
              agentId: agentIdMatch ? agentIdMatch[1] : null,
              size: `${Math.round(rect.width)}x${Math.round(rect.height)}`
            });
          }
        }
      }
    }
    
    return results.slice(0, 10);
  });
  
  console.log('找到卡片:', cards.length);
  cards.forEach((card, i) => {
    console.log(`  [${i}] ${card.className} (${card.size})`);
    console.log(`      agentId: ${card.agentId}`);
    console.log(`      text: ${card.text}`);
    console.log(`      href: ${card.href}`);
  });
  
  console.log('\n3. 截图...');
  await page.screenshot({ path: 'agents-page-debug.png', fullPage: true });
  console.log('截图已保存');
  
  await browser.close();
  console.log('\n=== 完成 ===');
  
  process.exit(0);
})();
