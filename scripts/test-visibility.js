const puppeteer = require('puppeteer');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  console.log('=== 测试登录（等待元素可见） ===\n');
  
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
  
  await sleep(5000); // 等待更长时间
  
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
  
  await sleep(3000);
  
  console.log('\n3. 等待输入框可见...');
  try {
    await page.waitForSelector('#form_item_username', { visible: true, timeout: 5000 });
    console.log('用户名输入框可见');
  } catch (e) {
    console.log('用户名输入框不可见:', e.message);
  }
  
  console.log('\n4. 填写账号密码...');
  await page.type('#form_item_username', 'kaizz', { delay: 50 });
  await page.type('#form_item_password', '123456', { delay: 50 });
  
  await sleep(1000);
  
  console.log('\n5. 勾选协议...');
  await page.evaluate(() => {
    const checkboxes = document.querySelectorAll('input[type="checkbox"]');
    console.log('找到 checkbox:', checkboxes.length);
    checkboxes.forEach((cb, i) => {
      if (!cb.checked) {
        cb.click();
        console.log('勾选了 checkbox');
      }
    });
  });
  
  await sleep(1000);
  
  console.log('\n6. 检查所有输入框和按钮的可见性...');
  const visibility = await page.evaluate(() => {
    const results = {};
    
    const usernameInput = document.querySelector('#form_item_username');
    if (usernameInput) {
      const rect = usernameInput.getBoundingClientRect();
      results.username = {
        visible: rect.width > 0 && rect.height > 0,
        size: `${rect.width}x${rect.height}`,
        value: usernameInput.value
      };
    }
    
    const passwordInput = document.querySelector('#form_item_password');
    if (passwordInput) {
      const rect = passwordInput.getBoundingClientRect();
      results.password = {
        visible: rect.width > 0 && rect.height > 0,
        size: `${rect.width}x${rect.height}`,
        value: passwordInput.value ? '***' : ''
      };
    }
    
    const captchaInput = document.querySelector('input[placeholder*="验证码"]');
    if (captchaInput) {
      const rect = captchaInput.getBoundingClientRect();
      results.captcha = {
        visible: rect.width > 0 && rect.height > 0,
        size: `${rect.width}x${rect.height}`,
        placeholder: captchaInput.placeholder
      };
    }
    
    const submitButton = document.querySelector('button[type="submit"]');
    if (submitButton) {
      const rect = submitButton.getBoundingClientRect();
      results.submit = {
        visible: rect.width > 0 && rect.height > 0,
        size: `${rect.width}x${rect.height}`,
        disabled: submitButton.disabled,
        text: submitButton.textContent?.trim()
      };
    }
    
    return results;
  });
  
  console.log('元素可见性:', JSON.stringify(visibility, null, 2));
  
  console.log('\n7. 截图...');
  await page.screenshot({ path: 'login-visibility-check.png', fullPage: true });
  console.log('截图已保存');
  
  await browser.close();
  console.log('\n=== 测试完成 ===');
  
  process.exit(0);
})();
