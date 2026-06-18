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
  
  console.log('\n1. 页面文本内容...');
  const pageText = await page.evaluate(() => {
    return document.body.innerText.substring(0, 2000);
  });
  console.log(pageText);
  
  console.log('\n2. 查找所有链接...');
  const links = await page.evaluate(() => {
    const allLinks = document.querySelectorAll('a');
    const results = [];
    
    for (const link of allLinks) {
      const href = link.href || '';
      const text = link.textContent?.trim() || '';
      
      if (href.includes('agent')) {
        results.push({
          href: href,
          text: text.substring(0, 50)
        });
      }
    }
    
    return results;
  });
  
  console.log('包含 agent 的链接:', links.length);
  links.forEach((link, i) => {
    console.log(`  [${i}] ${link.text} - ${link.href}`);
  });
  
  console.log('\n3. 查找所有卡片...');
  const cards = await page.evaluate(() => {
    const allDivs = document.querySelectorAll('div');
    const results = [];
    
    for (const div of allDivs) {
      const className = div.className || '';
      if (className.includes('card') || className.includes('agent')) {
        const rect = div.getBoundingClientRect();
        if (rect.width > 200 && rect.height > 100) {
          results.push({
            className: className.substring(0, 100),
            text: div.textContent?.substring(0, 100),
            size: `${Math.round(rect.width)}x${Math.round(rect.height)}`
          });
        }
      }
    }
    
    return results.slice(0, 10);
  });
  
  console.log('找到的卡片:', cards.length);
  cards.forEach((card, i) => {
    console.log(`  [${i}] ${card.className} (${card.size})`);
    console.log(`      文本：${card.text}`);
  });
  
  console.log('\n4. 截图...');
  await page.screenshot({ path: 'agents-page.png', fullPage: true });
  console.log('截图已保存：agents-page.png');
  
  await browser.close();
  console.log('\n=== 调试完成 ===');
  
  process.exit(0);
})();
