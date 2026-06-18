const puppeteer = require('puppeteer');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  console.log('=== 测试登录流程（带详细调试） ===\n');
  
  const browser = await puppeteer.launch({
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
    defaultViewport: { width: 1920, height: 1080 }
  });
  
  const page = await browser.newPage();
  
  page.on('console', msg => {
    const text = msg.text();
    if (text && !text.includes('css-') && !text.includes('@font-face')) {
      console.log('[页面日志]', text);
    }
  });
  
  console.log('1. 访问登录页面...');
  await page.goto('https://xiaozhi.me/login', {
    waitUntil: 'networkidle2',
    timeout: 30000
  });
  
  await sleep(3000);
  
  console.log('\n2. 切换到用户名模式...');
  await page.evaluate(() => {
    const tabs = document.querySelectorAll('.ant-tabs-tab, .ant-tabs-tab-btn');
    for (const tab of tabs) {
      if (tab.textContent?.trim() === '用户名') {
        const rect = tab.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          tab.click();
          return;
        }
      }
    }
  });
  
  await sleep(2000);
  
  console.log('\n3. 填写账号密码...');
  await page.type('#form_item_username', 'kaizz', { delay: 50 });
  await page.type('#form_item_password', '123456', { delay: 50 });
  
  await sleep(1000);
  
  console.log('\n4. 检查验证码是否存在...');
  const captchaExists = await page.evaluate(() => {
    const inputs = document.querySelectorAll('input');
    for (const input of inputs) {
      const placeholder = input.placeholder || '';
      const rect = input.getBoundingClientRect();
      if (placeholder.includes('验证码') && rect.width > 0 && rect.height > 0) {
        console.log('找到验证码输入框:', {
          id: input.id,
          placeholder: placeholder,
          visible: rect.width > 0
        });
        return true;
      }
    }
    return false;
  });
  
  console.log('是否需要验证码:', captchaExists ? '是' : '否');
  
  if (!captchaExists) {
    console.log('\n5. 不需要验证码，直接尝试登录...');
  } else {
    console.log('\n5. 需要验证码，使用备用策略...');
  }
  
  console.log('\n6. 勾选协议...');
  await page.evaluate(() => {
    const checkboxes = document.querySelectorAll('input[type="checkbox"]');
    console.log('找到 checkbox 数量:', checkboxes.length);
    checkboxes.forEach((cb, i) => {
      if (!cb.checked) {
        console.log('勾选第', i+1, '个 checkbox');
        cb.click();
      }
    });
  });
  
  await sleep(500);
  
  console.log('\n7. 点击登录按钮...');
  const loginResult = await page.evaluate(() => {
    const buttons = document.querySelectorAll('button[type="submit"], .ant-btn-primary');
    console.log('找到登录按钮数量:', buttons.length);
    
    for (const btn of buttons) {
      const text = btn.textContent?.trim() || '';
      const rect = btn.getBoundingClientRect();
      const disabled = btn.disabled;
      
      console.log('按钮信息:', {
        text: text,
        size: `${rect.width}x${rect.height}`,
        disabled: disabled,
        className: btn.className.substring(0, 80)
      });
      
      if (rect.width > 50 && rect.height > 30 && (text === '登 录' || text === '登录')) {
        btn.scrollIntoView();
        
        if (disabled) {
          console.log('按钮被禁用，尝试强制点击');
          btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        } else {
          btn.click();
        }
        
        return { success: true, disabled: disabled };
      }
    }
    
    return { success: false };
  });
  
  console.log('登录按钮点击结果:', loginResult);
  
  console.log('\n8. 等待登录跳转...');
  await sleep(5000);
  
  const currentUrl = page.url();
  console.log('当前 URL:', currentUrl);
  
  const isRedirected = currentUrl.includes('/console') || currentUrl.includes('/agents');
  console.log('是否跳转成功:', isRedirected ? '是 ✓' : '否 ✗');
  
  if (isRedirected) {
    console.log('\n✓ 登录成功！');
    
    const cookies = await page.cookies();
    console.log('获取到 cookies 数量:', cookies.length);
    
    const localStorageData = await page.evaluate(() => {
      const items = {};
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        items[key] = localStorage.getItem(key);
      }
      return items;
    });
    console.log('localStorage 项数量:', Object.keys(localStorageData).length);
    
    await page.screenshot({ path: 'login-success.png', fullPage: true });
    console.log('截图已保存：login-success.png');
  } else {
    console.log('\n✗ 登录失败，可能原因:');
    console.log('  1. 验证码错误');
    console.log('  2. 账号密码错误');
    console.log('  3. 按钮未正确点击');
    
    await page.screenshot({ path: 'login-failed.png', fullPage: true });
    console.log('截图已保存：login-failed.png');
  }
  
  await browser.close();
  console.log('\n=== 测试完成 ===');
  
  process.exit(0);
})();
