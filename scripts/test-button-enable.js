const puppeteer = require('puppeteer');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  console.log('=== 测试登录按钮启用条件 ===\n');
  
  const browser = await puppeteer.launch({
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
    defaultViewport: { width: 1920, height: 1080 }
  });
  
  const page = await browser.newPage();
  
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
        return;
      }
    }
  });
  
  await sleep(2000);
  
  console.log('\n3. 填写账号密码...');
  await page.type('#form_item_username', 'kaizz', { delay: 50 });
  await page.type('#form_item_password', '123456', { delay: 50 });
  
  await sleep(1000);
  
  console.log('\n4. 勾选协议...');
  await page.evaluate(() => {
    const checkboxes = document.querySelectorAll('input[type="checkbox"]');
    console.log('找到 checkbox:', checkboxes.length);
    checkboxes.forEach((cb, i) => {
      if (!cb.checked) {
        cb.click();
        console.log('勾选了第', i+1, '个 checkbox');
      }
    });
  });
  
  await sleep(500);
  
  console.log('\n5. 查找验证码图片和输入框...');
  const captchaInfo = await page.evaluate(() => {
    const images = document.querySelectorAll('img');
    let captchaImage = null;
    
    for (const img of images) {
      const rect = img.getBoundingClientRect();
      const src = img.src || '';
      if (rect.width > 50 && rect.height > 20 && (src.startsWith('blob:') || src.includes('captcha'))) {
        captchaImage = {
          src: src.substring(0, 100),
          width: rect.width,
          height: rect.height
        };
        break;
      }
    }
    
    const inputs = document.querySelectorAll('input');
    let captchaInput = null;
    
    for (const input of inputs) {
      const placeholder = input.placeholder || '';
      if (placeholder.includes('验证码')) {
        const rect = input.getBoundingClientRect();
        captchaInput = {
          placeholder: placeholder,
          visible: rect.width > 0 && rect.height > 0,
          disabled: input.disabled
        };
        break;
      }
    }
    
    return { image: captchaImage, input: captchaInput };
  });
  
  console.log('验证码图片:', captchaInfo.image);
  console.log('验证码输入框:', captchaInfo.input);
  
  console.log('\n6. 检查登录按钮状态...');
  const buttonState = await page.evaluate(() => {
    const btn = document.querySelector('button[type="submit"]');
    if (!btn) return null;
    
    const rect = btn.getBoundingClientRect();
    return {
      disabled: btn.disabled,
      ariaDisabled: btn.getAttribute('aria-disabled'),
      className: btn.className,
      size: `${rect.width}x${rect.height}`,
      visible: rect.width > 0 && rect.height > 0
    };
  });
  
  console.log('登录按钮:', buttonState);
  
  console.log('\n7. 尝试直接启用登录按钮并点击...');
  const forceClickResult = await page.evaluate(() => {
    const btn = document.querySelector('button[type="submit"]');
    if (!btn) return { success: false, reason: 'button not found' };
    
    console.log('按钮当前 disabled:', btn.disabled);
    
    // 尝试移除 disabled 属性
    if (btn.disabled) {
      btn.removeAttribute('disabled');
      btn.removeAttribute('aria-disabled');
      console.log('移除了 disabled 属性');
    }
    
    // 强制点击
    btn.scrollIntoView();
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    console.log('执行了 dispatchEvent 点击');
    
    return { success: true, wasDisabled: btn.disabled };
  });
  
  console.log('强制点击结果:', forceClickResult);
  
  console.log('\n8. 等待登录响应...');
  await sleep(8000);
  
  const currentUrl = page.url();
  console.log('当前 URL:', currentUrl);
  
  const isRedirected = currentUrl.includes('/console') || currentUrl.includes('/agents');
  console.log('是否跳转:', isRedirected ? '是 ✓' : '否 ✗');
  
  if (isRedirected) {
    console.log('\n✓ 登录成功！');
    
    // 保存会话
    const cookies = await page.cookies();
    const localStorageData = await page.evaluate(() => {
      const items = {};
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        items[key] = localStorage.getItem(key);
      }
      return items;
    });
    
    const fs = require('fs');
    const path = require('path');
    const sessionPath = path.join(__dirname, 'session', 'session.json');
    
    if (!fs.existsSync(path.dirname(sessionPath))) {
      fs.mkdirSync(path.dirname(sessionPath), { recursive: true });
    }
    
    const sessionData = {
      cookies,
      localStorage: localStorageData,
      username: 'kaizz',
      savedAt: new Date().toISOString(),
      autoLogin: true,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
    };
    
    fs.writeFileSync(sessionPath, JSON.stringify(sessionData, null, 2));
    console.log('会话已保存到:', sessionPath);
  } else {
    console.log('\n✗ 登录失败');
    
    // 截图
    await page.screenshot({ path: 'login-failure-debug.png', fullPage: true });
    console.log('调试截图已保存：login-failure-debug.png');
  }
  
  await browser.close();
  console.log('\n=== 测试完成 ===');
  
  process.exit(0);
})();
