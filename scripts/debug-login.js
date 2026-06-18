const puppeteer = require('puppeteer');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  console.log('=== 调试登录失败原因 ===\n');
  
  const browser = await puppeteer.launch({
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
    defaultViewport: { width: 1920, height: 1080 }
  });
  
  const page = await browser.newPage();
  
  page.on('response', response => {
    const url = response.url();
    const status = response.status();
    if (url.includes('login') || url.includes('auth')) {
      console.log('[HTTP 响应]', status, url);
      
      if (status >= 400) {
        console.log('  错误状态:', status);
      }
    }
  });
  
  page.on('pageerror', error => {
    console.log('[页面错误]', error.message);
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
        return;
      }
    }
  });
  
  await sleep(2000);
  
  console.log('\n3. 填写账号密码...');
  await page.type('#form_item_username', 'kaizz', { delay: 50 });
  await page.type('#form_item_password', '123456', { delay: 50 });
  
  await sleep(1000);
  
  console.log('\n4. 检查登录按钮状态...');
  const buttonState = await page.evaluate(() => {
    const buttons = document.querySelectorAll('button[type="submit"], .ant-btn-primary');
    const results = [];
    
    for (const btn of buttons) {
      const rect = btn.getBoundingClientRect();
      const text = btn.textContent?.trim() || '';
      const disabled = btn.disabled;
      const ariaDisabled = btn.getAttribute('aria-disabled');
      
      if (rect.width > 50 && rect.height > 30 && (text === '登 录' || text === '登录')) {
        results.push({
          text: text,
          disabled: disabled,
          ariaDisabled: ariaDisabled,
          className: btn.className,
          hasOnClick: !!btn.onclick,
          parentClass: btn.parentElement?.className
        });
      }
    }
    
    return results;
  });
  
  console.log('登录按钮状态:', JSON.stringify(buttonState, null, 2));
  
  console.log('\n5. 检查是否有错误提示...');
  const errorMessages = await page.evaluate(() => {
    const allElements = document.querySelectorAll('*');
    const errors = [];
    
    for (const el of allElements) {
      const text = el.textContent?.trim() || '';
      const style = window.getComputedStyle(el);
      
      if ((text.includes('错误') || text.includes('失败') || text.includes('不正确') || text.includes('invalid')) && text.length < 100) {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          errors.push({
            text: text,
            color: style.color,
            visible: true
          });
        }
      }
    }
    
    return errors;
  });
  
  console.log('错误提示:', errorMessages.length > 0 ? errorMessages : '无');
  
  console.log('\n6. 检查表单验证...');
  const formValidation = await page.evaluate(() => {
    const forms = document.querySelectorAll('form');
    const results = [];
    
    for (const form of forms) {
      const rect = form.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const inputs = form.querySelectorAll('input');
        const inputStates = [];
        
        for (const input of inputs) {
          inputStates.push({
            type: input.type,
            id: input.id,
            value: input.value ? input.value.substring(0, 20) + '...' : '(空)',
            required: input.required,
            validity: input.validity?.valid
          });
        }
        
        results.push({
          action: form.action,
          inputs: inputStates
        });
      }
    }
    
    return results;
  });
  
  console.log('表单状态:', JSON.stringify(formValidation, null, 2));
  
  console.log('\n7. 截图保存...');
  await page.screenshot({ path: 'debug-login-state.png', fullPage: true });
  console.log('截图已保存：debug-login-state.png');
  
  console.log('\n8. 检查验证码输入框状态...');
  const captchaState = await page.evaluate(() => {
    const inputs = document.querySelectorAll('input');
    for (const input of inputs) {
      const placeholder = input.placeholder || '';
      if (placeholder.includes('验证码')) {
        const rect = input.getBoundingClientRect();
        return {
          found: true,
          id: input.id,
          placeholder: placeholder,
          value: input.value || '(空)',
          visible: rect.width > 0,
          disabled: input.disabled
        };
      }
    }
    return { found: false };
  });
  
  console.log('验证码输入框:', captchaState);
  
  await browser.close();
  console.log('\n=== 调试完成 ===');
  
  process.exit(0);
})();
