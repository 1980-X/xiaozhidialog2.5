const puppeteer = require('puppeteer');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  console.log('=== 完整登录流程测试 ===\n');
  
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
  
  console.log('\n4. 检查登录按钮初始状态...');
  let buttonDisabled = await page.evaluate(() => {
    const btn = document.querySelector('button[type="submit"]');
    return btn ? btn.disabled : null;
  });
  console.log('按钮禁用状态:', buttonDisabled);
  
  console.log('\n5. 查找并点击验证码输入框...');
  const captchaInputFound = await page.evaluate(() => {
    const inputs = document.querySelectorAll('input');
    for (const input of inputs) {
      const placeholder = input.placeholder || '';
      if (placeholder.includes('验证码')) {
        const rect = input.getBoundingClientRect();
        console.log('找到验证码输入框:', {
          placeholder: placeholder,
          visible: rect.width > 0,
          disabled: input.disabled
        });
        
        input.focus();
        input.scrollIntoView();
        return true;
      }
    }
    return false;
  });
  
  console.log('验证码输入框:', captchaInputFound ? '找到' : '未找到');
  
  await sleep(500);
  
  console.log('\n6. 填写验证码（使用测试值）...');
  await page.type('input[placeholder*="验证码"]', 'TEST', { delay: 50 });
  console.log('已填写验证码：TEST');
  
  await sleep(1000);
  
  console.log('\n7. 检查登录按钮状态变化...');
  buttonDisabled = await page.evaluate(() => {
    const btn = document.querySelector('button[type="submit"]');
    return btn ? btn.disabled : null;
  });
  console.log('按钮禁用状态:', buttonDisabled ? '仍禁用' : '已启用');
  
  console.log('\n8. 勾选协议...');
  await page.evaluate(() => {
    const checkboxes = document.querySelectorAll('input[type="checkbox"]');
    checkboxes.forEach(cb => {
      if (!cb.checked) cb.click();
    });
  });
  
  await sleep(500);
  
  console.log('\n9. 再次检查登录按钮状态...');
  buttonDisabled = await page.evaluate(() => {
    const btn = document.querySelector('button[type="submit"]');
    const rect = btn.getBoundingClientRect();
    return {
      disabled: btn.disabled,
      visible: rect.width > 0 && rect.height > 0,
      size: `${rect.width}x${rect.height}`
    };
  });
  console.log('按钮状态:', buttonDisabled);
  
  console.log('\n10. 尝试点击登录按钮...');
  const clicked = await page.evaluate(() => {
    const btn = document.querySelector('button[type="submit"]');
    if (btn) {
      console.log('点击登录按钮，disabled:', btn.disabled);
      btn.click();
      return true;
    }
    return false;
  });
  
  console.log('点击结果:', clicked ? '成功' : '失败');
  
  console.log('\n11. 等待登录响应...');
  await sleep(8000);
  
  const currentUrl = page.url();
  console.log('\n12. 当前 URL:', currentUrl);
  
  const isRedirected = currentUrl.includes('/console') || currentUrl.includes('/agents');
  console.log('是否跳转:', isRedirected ? '是 ✓' : '否 ✗');
  
  await browser.close();
  console.log('\n=== 测试完成 ===');
  
  process.exit(0);
})();
