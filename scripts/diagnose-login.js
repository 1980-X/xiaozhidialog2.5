const puppeteer = require('puppeteer');

(async () => {
  console.log('=== 诊断小智登录页面结构 ===\n');
  
  try {
    const browser = await puppeteer.launch({
      headless: 'new',
      args: ['--no-sandbox', '--disable-setuid-sandbox']
    });
    
    const page = await browser.newPage();
    
    console.log('访问登录页面...');
    await page.goto('https://xiaozhi.me/login', {
      waitUntil: 'domcontentloaded',
      timeout: 30000
    });
    
    await page.waitForSelector('input[type="text"], input[type="email"], input:not([type])', { timeout: 5000 });
    
    // 获取所有输入框
    const inputs = await page.evaluate(() => {
      const inputsList = document.querySelectorAll('input');
      const result = [];
      inputsList.forEach(input => {
        result.push({
          tag: input.tagName,
          type: input.type,
          id: input.id || null,
          name: input.name || null,
          className: input.className || null,
          placeholder: input.placeholder || null
        });
      });
      return result;
    });
    
    console.log('\n找到的输入框:');
    inputs.forEach((input, index) => {
      console.log(`${index + 1}. ${JSON.stringify(input)}`);
    });
    
    // 获取所有按钮
    const buttons = await page.evaluate(() => {
      const buttonsList = document.querySelectorAll('button, input[type="submit"]');
      return Array.from(buttonsList).map(btn => ({
        tag: btn.tagName,
        type: btn.type,
        id: btn.id || null,
        text: btn.textContent.trim(),
        className: btn.className || null
      }));
    });
    
    console.log('\n找到的按钮:');
    buttons.forEach((btn, index) => {
      console.log(`${index + 1}. ${JSON.stringify(btn)}`);
    });
    
    // 获取页面完整 HTML 结构（简化版）
    const pageStructure = await page.evaluate(() => {
      const forms = document.querySelectorAll('form');
      const result = [];
      forms.forEach(form => {
        result.push({
          id: form.id || null,
          className: form.className || null,
          action: form.action || null,
          inputs: Array.from(form.querySelectorAll('input')).map(i => ({
            type: i.type,
            id: i.id,
            name: i.name
          }))
        });
      });
      return result;
    });
    
    console.log('\n表单结构:');
    pageStructure.forEach((form, index) => {
      console.log(`${index + 1}. ${JSON.stringify(form)}`);
    });
    
    await browser.close();
    console.log('\n=== 诊断完成 ===');
    
  } catch (error) {
    console.error('诊断失败:', error.message);
    process.exit(1);
  }
})();
