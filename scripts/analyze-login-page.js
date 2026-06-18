const puppeteer = require('puppeteer');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  console.log('=== 分析登录页面结构 ===\n');
  
  const browser = await puppeteer.launch({
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
    defaultViewport: { width: 1920, height: 1080 }
  });
  
  const page = await browser.newPage();
  
  console.log('访问登录页面...');
  await page.goto('https://xiaozhi.me/login', {
    waitUntil: 'networkidle2',
    timeout: 30000
  });
  
  await sleep(3000);
  
  console.log('\n1. 查找所有可能的登录模式切换按钮...');
  const modeSwitchInfo = await page.evaluate(() => {
    const allElements = document.querySelectorAll('*');
    const switchCandidates = [];
    
    for (const el of allElements) {
      const text = el.textContent || '';
      const tagName = el.tagName;
      const className = el.className || '';
      const id = el.id || '';
      
      if (text.includes('用户名') || text.includes('手机号') || text.includes('密码') || text.includes('扫码')) {
        const rect = el.getBoundingClientRect();
        switchCandidates.push({
          tag: tagName,
          id: id || null,
          className: className.substring(0, 100),
          text: text.trim().substring(0, 50),
          visible: rect.width > 0 && rect.height > 0,
          isButton: tagName === 'BUTTON' || tagName === 'A' || tagName === 'DIV' || tagName === 'SPAN',
          rect: { x: rect.left, y: rect.top, width: rect.width, height: rect.height }
        });
      }
    }
    
    return switchCandidates;
  });
  
  console.log('找到可能的模式切换元素:', modeSwitchInfo.length);
  modeSwitchInfo.forEach((el, i) => {
    console.log(`  [${i}] <${el.tag}> "${el.text}" - 可见：${el.visible}, 按钮：${el.isButton}`);
  });
  
  console.log('\n2. 查找所有输入框...');
  const inputsInfo = await page.evaluate(() => {
    const inputs = document.querySelectorAll('input');
    return Array.from(inputs).map(input => ({
      tag: input.tagName,
      type: input.type || null,
      id: input.id || null,
      name: input.name || null,
      className: (input.className || '').substring(0, 100),
      placeholder: input.placeholder || null,
      visible: input.offsetWidth > 0
    }));
  });
  
  console.log('找到输入框:', inputsInfo.length);
  inputsInfo.forEach((el, i) => {
    console.log(`  [${i}] <${el.tag} type="${el.type}"> id="${el.id}" name="${el.name}" placeholder="${el.placeholder}"`);
  });
  
  console.log('\n3. 查找所有按钮...');
  const buttonsInfo = await page.evaluate(() => {
    const buttons = document.querySelectorAll('button, [role="button"], .ant-btn');
    return Array.from(buttons).map(btn => {
      const rect = btn.getBoundingClientRect();
      return {
        tag: btn.tagName,
        type: btn.type || null,
        id: btn.id || null,
        className: (btn.className || '').substring(0, 100),
        text: (btn.textContent || '').trim().substring(0, 50),
        visible: rect.width > 0 && rect.height > 0
      };
    });
  });
  
  console.log('找到按钮:', buttonsInfo.length);
  buttonsInfo.forEach((el, i) => {
    console.log(`  [${i}] <${el.tag}> "${el.text}" (id="${el.id}")`);
  });
  
  console.log('\n4. 尝试点击用户名模式切换按钮...');
  
  const switchSuccess = await page.evaluate(() => {
    const allElements = document.querySelectorAll('*');
    
    for (const el of allElements) {
      const text = el.textContent || '';
      if (text.includes('用户名') && !text.includes('输入用户名')) {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          el.click();
          console.log('点击了元素:', text.trim());
          return true;
        }
      }
    }
    
    return false;
  });
  
  console.log('切换结果:', switchSuccess ? '成功' : '未找到切换按钮');
  
  await sleep(2000);
  
  console.log('\n5. 切换后重新检查输入框...');
  const inputsAfterSwitch = await page.evaluate(() => {
    const inputs = document.querySelectorAll('input');
    return Array.from(inputs).map(input => ({
      tag: input.tagName,
      type: input.type || null,
      id: input.id || null,
      name: input.name || null,
      className: (input.className || '').substring(0, 100),
      placeholder: input.placeholder || null,
      visible: input.offsetWidth > 0
    }));
  });
  
  console.log('切换后输入框:', inputsAfterSwitch.length);
  inputsAfterSwitch.forEach((el, i) => {
    console.log(`  [${i}] <${el.tag} type="${el.type}"> id="${el.id}" name="${el.name}" placeholder="${el.placeholder}"`);
  });
  
  console.log('\n6. 截图查看登录页面...');
  await page.screenshot({ path: 'login-page-analysis.png', fullPage: true });
  console.log('截图已保存：login-page-analysis.png');
  
  await browser.close();
  console.log('\n=== 分析完成 ===');
  
  process.exit(0);
})();
