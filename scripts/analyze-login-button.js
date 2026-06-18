const puppeteer = require('puppeteer');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  console.log('=== 分析登录按钮 ===\n');
  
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
  
  console.log('\n1. 切换到用户名模式...');
  await page.evaluate(() => {
    const allTabs = document.querySelectorAll('.ant-tabs-tab, .ant-tabs-tab-btn');
    for (const tab of allTabs) {
      const text = tab.textContent?.trim() || '';
      if (text === '用户名') {
        const rect = tab.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          tab.click();
          return;
        }
      }
    }
  });
  
  await sleep(2000);
  
  console.log('\n2. 查找所有可能的登录按钮...');
  const buttonsInfo = await page.evaluate(() => {
    const allElements = document.querySelectorAll('*');
    const buttonCandidates = [];
    
    for (const el of allElements) {
      const text = el.textContent?.trim() || '';
      const tagName = el.tagName;
      const className = el.className || '';
      const id = el.id || '';
      const rect = el.getBoundingClientRect();
      
      if ((text.includes('登录') || text === '登 录') && rect.width > 0 && rect.height > 0) {
        buttonCandidates.push({
          tag: tagName,
          id: id || null,
          className: className.substring(0, 150),
          text: text,
          role: el.getAttribute('role'),
          type: el.getAttribute('type'),
          disabled: el.disabled || false,
          rect: { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
          isClickable: rect.width > 50 && rect.height > 30
        });
      }
    }
    
    return buttonCandidates;
  });
  
  console.log('找到登录按钮候选:', buttonsInfo.length);
  buttonsInfo.forEach((el, i) => {
    console.log(`  [${i}] <${el.tag}> "${el.text}" (type="${el.type}", disabled=${el.disabled})`);
    console.log(`      class="${el.className.substring(0, 100)}..."`);
    console.log(`      位置：(${el.rect.x}, ${el.rect.y}), 大小：${el.rect.width}x${el.rect.height}`);
  });
  
  console.log('\n3. 查找 submit 按钮...');
  const submitButtons = await page.evaluate(() => {
    const buttons = document.querySelectorAll('button[type="submit"], input[type="submit"]');
    return Array.from(buttons).map(btn => {
      const rect = btn.getBoundingClientRect();
      return {
        tag: btn.tagName,
        type: btn.type,
        id: btn.id,
        text: btn.textContent?.trim() || btn.value || null,
        className: btn.className,
        visible: rect.width > 0 && rect.height > 0
      };
    });
  });
  
  console.log('找到 submit 按钮:', submitButtons.length);
  submitButtons.forEach((el, i) => {
    console.log(`  [${i}] <${el.tag}> text="${el.text}" visible=${el.visible}`);
  });
  
  console.log('\n4. 查找 form 元素...');
  const formsInfo = await page.evaluate(() => {
    const forms = document.querySelectorAll('form');
    return Array.from(forms).map((form, i) => {
      const rect = form.getBoundingClientRect();
      return {
        index: i,
        id: form.id || null,
        className: form.className,
        action: form.action,
        childCount: form.children.length,
        visible: rect.width > 0 && rect.height > 0
      };
    });
  });
  
  console.log('找到 form:', formsInfo.length);
  formsInfo.forEach((el, i) => {
    console.log(`  [${i}] id="${el.id}" children=${el.childCount} visible=${el.visible}`);
  });
  
  console.log('\n5. 尝试填写表单并截图...');
  
  await page.type('#form_item_username', 'kaizz', { delay: 50 });
  await page.type('#form_item_password', '123456', { delay: 50 });
  
  await sleep(1000);
  
  await page.screenshot({ path: 'login-form-filled.png', fullPage: true });
  console.log('截图已保存：login-form-filled.png');
  
  console.log('\n6. 尝试点击登录按钮（使用多种方法）...');
  
  const clickResult = await page.evaluate(() => {
    const allElements = document.querySelectorAll('*');
    
    for (const el of allElements) {
      const text = el.textContent?.trim() || '';
      const rect = el.getBoundingClientRect();
      
      if ((text === '登 录' || text === '登录') && rect.width > 50 && rect.height > 30) {
        console.log('尝试点击按钮:', {
          tag: el.tagName,
          class: el.className.substring(0, 80),
          text: text
        });
        
        el.scrollIntoView();
        
        if (el.tagName === 'BUTTON') {
          el.click();
          console.log('使用 click() 方法');
          return { success: true, method: 'direct click' };
        } else {
          el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          console.log('使用 dispatchEvent 方法');
          return { success: true, method: 'dispatchEvent' };
        }
      }
    }
    
    return { success: false, method: null };
  });
  
  console.log('点击结果:', clickResult);
  
  await sleep(3000);
  
  const currentUrl = page.url();
  console.log('\n7. 当前 URL:', currentUrl);
  
  const isRedirected = currentUrl.includes('/console') || currentUrl.includes('/agents');
  console.log('是否跳转:', isRedirected ? '是' : '否');
  
  await browser.close();
  console.log('\n=== 分析完成 ===');
  
  process.exit(0);
})();
