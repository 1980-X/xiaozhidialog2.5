const puppeteer = require('puppeteer');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  console.log('=== 详细分析登录模式切换 ===\n');
  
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
  
  console.log('\n1. 初始状态 - 查找所有输入框及其属性...');
  let inputsInfo = await page.evaluate(() => {
    const inputs = document.querySelectorAll('input');
    return Array.from(inputs).map(input => ({
      tag: input.tagName,
      type: input.type || null,
      id: input.id || null,
      name: input.name || null,
      className: (input.className || '').substring(0, 100),
      placeholder: input.placeholder || null,
      visible: input.offsetWidth > 0,
      parentText: input.parentElement?.textContent?.substring(0, 100) || null
    }));
  });
  
  console.log('初始输入框:');
  inputsInfo.forEach((el, i) => {
    console.log(`  [${i}] id="${el.id}" type="${el.type}" placeholder="${el.placeholder}" 可见=${el.visible}`);
  });
  
  console.log('\n2. 查找登录模式切换的 Tab 元素...');
  const tabsInfo = await page.evaluate(() => {
    const allDivs = document.querySelectorAll('div');
    const tabCandidates = [];
    
    for (const div of allDivs) {
      const text = div.textContent?.trim() || '';
      const rect = div.getBoundingClientRect();
      
      if (text === '手机号' || text === '用户名') {
        tabCandidates.push({
          id: div.id || null,
          className: div.className || null,
          text: text,
          visible: rect.width > 0 && rect.height > 0,
          role: div.getAttribute('role'),
          ariaSelected: div.getAttribute('aria-selected'),
          onClick: div.onclick ? 'has onclick' : 'no onclick'
        });
      }
    }
    
    return tabCandidates;
  });
  
  console.log('找到 Tab 候选元素:', tabsInfo.length);
  tabsInfo.forEach((el, i) => {
    console.log(`  [${i}] "${el.text}" class="${el.className?.substring(0, 50)}" aria-selected=${el.ariaSelected}`);
  });
  
  console.log('\n3. 尝试精确点击"用户名"Tab...');
  
  const usernameTabResult = await page.evaluate(() => {
    const allDivs = document.querySelectorAll('div');
    
    for (const div of allDivs) {
      const text = div.textContent?.trim() || '';
      if (text === '用户名') {
        const rect = div.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          console.log('找到用户名 Tab:', {
            id: div.id,
            className: div.className,
            role: div.getAttribute('role'),
            ariaSelected: div.getAttribute('aria-selected')
          });
          
          div.scrollIntoView();
          div.click();
          
          return {
            success: true,
            id: div.id,
            className: div.className
          };
        }
      }
    }
    
    return { success: false };
  });
  
  console.log('点击结果:', usernameTabResult);
  
  await sleep(3000);
  
  console.log('\n4. 切换后 - 重新检查所有输入框...');
  inputsInfo = await page.evaluate(() => {
    const inputs = document.querySelectorAll('input');
    return Array.from(inputs).map(input => ({
      tag: input.tagName,
      type: input.type || null,
      id: input.id || null,
      name: input.name || null,
      className: (input.className || '').substring(0, 100),
      placeholder: input.placeholder || null,
      visible: input.offsetWidth > 0,
      parentText: input.parentElement?.textContent?.substring(0, 100) || null
    }));
  });
  
  console.log('切换后输入框:');
  inputsInfo.forEach((el, i) => {
    console.log(`  [${i}] id="${el.id}" type="${el.type}" placeholder="${el.placeholder}" 可见=${el.visible}`);
  });
  
  console.log('\n5. 查找用户名和密码输入框的特征...');
  const usernameInputInfo = await page.evaluate(() => {
    const inputs = document.querySelectorAll('input');
    const results = [];
    
    for (const input of inputs) {
      const rect = input.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const placeholder = input.placeholder || '';
        const parent = input.parentElement;
        const label = parent?.previousElementSibling?.textContent?.trim() || 
                      parent?.querySelector('label')?.textContent?.trim() || null;
        
        results.push({
          id: input.id,
          name: input.name,
          type: input.type,
          placeholder: placeholder,
          label: label,
          className: input.className.substring(0, 80),
          hasFocus: document.activeElement === input
        });
      }
    }
    
    return results;
  });
  
  console.log('可见输入框详情:');
  usernameInputInfo.forEach((el, i) => {
    console.log(`  [${i}] id="${el.id}" placeholder="${el.placeholder}" label="${el.label}"`);
  });
  
  console.log('\n6. 尝试自动填写并测试登录...');
  
  const fillResult = await page.evaluate(() => {
    const inputs = document.querySelectorAll('input');
    let usernameInput = null;
    let passwordInput = null;
    
    for (const input of inputs) {
      const placeholder = input.placeholder || '';
      const rect = input.getBoundingClientRect();
      
      if (rect.width > 0 && rect.height > 0) {
        if (placeholder.includes('用户名') || placeholder.includes('账号') || placeholder.includes('手机号')) {
          usernameInput = input;
        } else if (placeholder.includes('密码')) {
          passwordInput = input;
        }
      }
    }
    
    console.log('找到的输入框:', {
      username: usernameInput ? { id: usernameInput.id, placeholder: usernameInput.placeholder } : null,
      password: passwordInput ? { id: passwordInput.id, placeholder: passwordInput.placeholder } : null
    });
    
    if (usernameInput) {
      usernameInput.value = 'kaizz';
      usernameInput.dispatchEvent(new Event('input', { bubbles: true }));
      usernameInput.dispatchEvent(new Event('change', { bubbles: true }));
    }
    
    if (passwordInput) {
      passwordInput.value = '123456';
      passwordInput.dispatchEvent(new Event('input', { bubbles: true }));
      passwordInput.dispatchEvent(new Event('change', { bubbles: true }));
    }
    
    return {
      usernameFound: !!usernameInput,
      passwordFound: !!passwordInput
    };
  });
  
  console.log('填写结果:', fillResult);
  
  await sleep(2000);
  
  console.log('\n7. 截图...');
  await page.screenshot({ path: 'login-page-username-mode.png', fullPage: true });
  console.log('截图已保存：login-page-username-mode.png');
  
  await browser.close();
  console.log('\n=== 分析完成 ===');
  
  process.exit(0);
})();
