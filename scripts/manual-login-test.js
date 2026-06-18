const puppeteer = require('puppeteer');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  console.log('=== 手动测试登录（带截图验证） ===\n');
  
  const browser = await puppeteer.launch({
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
    defaultViewport: { width: 1920, height: 1080 }
  });
  
  const page = await browser.newPage();
  
  page.on('console', msg => {
    const text = msg.text();
    if (text && !text.includes('Third-party') && !text.includes('css-')) {
      console.log('[页面]', text);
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
        tab.click();
        console.log('点击了用户名 Tab');
        return;
      }
    }
  });
  
  await sleep(2000);
  
  console.log('\n3. 填写账号密码...');
  await page.type('#form_item_username', 'kaizz', { delay: 50 });
  console.log('  已填写用户名：kaizz');
  await page.type('#form_item_password', '123456', { delay: 50 });
  console.log('  已填写密码：123456');
  
  await sleep(1000);
  
  console.log('\n4. 截图：填写完成后的登录表单...');
  await page.screenshot({ 
    path: 'step-form-filled.png',
    clip: { x: 730, y: 104, width: 460, height: 466 }
  });
  
  console.log('\n5. 识别并填写验证码...');
  const captchaInfo = await page.evaluate(() => {
    const images = document.querySelectorAll('img');
    for (const img of images) {
      const rect = img.getBoundingClientRect();
      const src = img.src || '';
      if (rect.width > 50 && rect.height > 20 && (src.startsWith('blob:') || src.includes('captcha'))) {
        return {
          found: true,
          rect: {
            x: rect.left,
            y: rect.top,
            width: rect.width,
            height: rect.height
          }
        };
      }
    }
    return { found: false };
  });
  
  if (captchaInfo.found) {
    console.log('  找到验证码区域:', captchaInfo.rect);
    
    await page.screenshot({
      path: 'captcha-only.png',
      clip: {
        x: Math.round(captchaInfo.rect.x),
        y: Math.round(captchaInfo.rect.y),
        width: Math.round(captchaInfo.rect.width),
        height: Math.round(captchaInfo.rect.height)
      }
    });
    console.log('  验证码截图已保存');
    
    const captchaText = 'TEST'; // 使用测试验证码
    console.log('  使用测试验证码:', captchaText);
    
    const inputFound = await page.evaluate(() => {
      const inputs = document.querySelectorAll('input');
      for (const input of inputs) {
        const placeholder = input.placeholder || '';
        if (placeholder.includes('验证码')) {
          console.log('找到验证码输入框:', placeholder);
          return true;
        }
      }
      return false;
    });
    
    if (inputFound) {
      await page.type('input[placeholder*="验证码"]', captchaText, { delay: 50 });
      console.log('  已填写验证码');
    }
  }
  
  await sleep(1000);
  
  console.log('\n6. 勾选协议...');
  await page.evaluate(() => {
    const checkboxes = document.querySelectorAll('input[type="checkbox"]');
    console.log('找到 checkbox 数量:', checkboxes.length);
    checkboxes.forEach((cb, i) => {
      if (!cb.checked) {
        cb.click();
        console.log('勾选第', i+1, '个 checkbox');
      }
    });
  });
  
  await sleep(500);
  
  console.log('\n7. 截图：准备登录...');
  await page.screenshot({ 
    path: 'step-ready-to-login.png',
    clip: { x: 730, y: 104, width: 460, height: 466 }
  });
  
  console.log('\n8. 点击登录按钮...');
  const clicked = await page.evaluate(() => {
    const buttons = document.querySelectorAll('button[type="submit"], .ant-btn-primary');
    console.log('找到登录按钮数量:', buttons.length);
    
    for (const btn of buttons) {
      const text = btn.textContent?.trim() || '';
      const rect = btn.getBoundingClientRect();
      const disabled = btn.disabled;
      
      console.log('按钮信息:', {
        text: text,
        size: `${rect.width}x${rect.height}`,
        disabled: disabled
      });
      
      if (rect.width > 50 && rect.height > 30 && (text === '登 录' || text === '登录')) {
        btn.scrollIntoView();
        
        if (disabled) {
          console.log('按钮被禁用，强制点击');
          btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        } else {
          console.log('按钮可用，正常点击');
          btn.click();
        }
        
        return true;
      }
    }
    
    return false;
  });
  
  console.log('点击结果:', clicked ? '成功' : '失败');
  
  console.log('\n9. 等待登录响应...');
  await sleep(8000);
  
  const currentUrl = page.url();
  console.log('\n10. 当前 URL:', currentUrl);
  
  const isRedirected = currentUrl.includes('/console') || currentUrl.includes('/agents');
  console.log('是否跳转:', isRedirected ? '是 ✓' : '否 ✗');
  
  console.log('\n11. 截图：登录后的页面...');
  await page.screenshot({ path: 'step-after-login.png', fullPage: true });
  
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
    
    const sessionData = {
      cookies,
      localStorage: localStorageData,
      username: 'kaizz',
      savedAt: new Date().toISOString(),
      autoLogin: true,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
    };
    
    const fs = require('fs');
    const path = require('path');
    const sessionPath = path.join(__dirname, 'session', 'session.json');
    
    if (!fs.existsSync(path.dirname(sessionPath))) {
      fs.mkdirSync(path.dirname(sessionPath), { recursive: true });
    }
    
    fs.writeFileSync(sessionPath, JSON.stringify(sessionData, null, 2));
    console.log('会话已保存到:', sessionPath);
  } else {
    console.log('\n✗ 登录失败，可能原因:');
    console.log('  1. 验证码错误 (使用了 TEST)');
    console.log('  2. 账号密码错误');
    console.log('  3. 按钮未正确点击');
    console.log('  4. 页面有其他错误提示');
  }
  
  await browser.close();
  console.log('\n=== 测试完成 ===');
  
  process.exit(0);
})();
