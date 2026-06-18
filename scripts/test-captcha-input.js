const puppeteer = require('puppeteer');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  console.log('=== 测试正确的验证码输入 ===\n');
  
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
  
  console.log('2. 切换到用户名模式...');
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
  
  console.log('3. 填写账号密码...');
  await page.type('#form_item_username', 'kaizz', { delay: 50 });
  await page.type('#form_item_password', '123456', { delay: 50 });
  
  await sleep(1000);
  
  console.log('4. 勾选协议...');
  await page.evaluate(() => {
    const checkboxes = document.querySelectorAll('input[type="checkbox"]');
    checkboxes.forEach(cb => {
      if (!cb.checked) cb.click();
    });
  });
  
  await sleep(500);
  
  console.log('5. 查找并识别验证码...');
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
    console.log('验证码区域:', captchaInfo.rect);
    
    const captchaBuffer = await page.screenshot({
      clip: {
        x: Math.round(captchaInfo.rect.x),
        y: Math.round(captchaInfo.rect.y),
        width: Math.round(captchaInfo.rect.width),
        height: Math.round(captchaInfo.rect.height)
      },
      type: 'jpeg',
      quality: 90
    });
    
    const { siliconFlowClient } = require('./siliconflow.js');
    const base64Image = captchaBuffer.toString('base64');
    
    const response = await siliconFlowClient.chat({
      model: 'Qwen/Qwen2-VL-72B-Instruct',
      messages: [{
        role: 'user',
        content: [
          { type: 'image_url', image_url: `data:image/jpeg;base64,${base64Image}` },
          { type: 'text', text: '请识别这张图片中的验证码内容，只返回 4 位字母或数字，不要任何其他内容。' }
        ]
      }],
      maxTokens: 10,
      temperature: 0.1
    });
    
    const captchaText = response.trim().replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    const finalCaptcha = captchaText.match(/[A-Z0-9]{4}/) ? captchaText.match(/[A-Z0-9]{4}/)[0] : captchaText.substring(0, 4);
    
    console.log('识别的验证码:', captchaText);
    console.log('最终使用的验证码:', finalCaptcha);
    
    console.log('6. 找到正确的验证码输入框并填写...');
    
    // 使用 JavaScript 直接找到正确的输入框并设置值
    const inputResult = await page.evaluate((captchaValue) => {
      const inputs = document.querySelectorAll('input');
      let captchaInput = null;
      
      for (const input of inputs) {
        const placeholder = input.placeholder || '';
        const rect = input.getBoundingClientRect();
        
        console.log('检查输入框:', {
          placeholder: placeholder,
          type: input.type,
          visible: rect.width > 0 && rect.height > 0
        });
        
        if (placeholder.includes('验证码') && rect.width > 0 && rect.height > 0 && input.type === 'text') {
          captchaInput = input;
          break;
        }
      }
      
      if (captchaInput) {
        console.log('找到验证码输入框，准备填写');
        
        // 聚焦并触发事件
        captchaInput.focus();
        captchaInput.value = captchaValue;
        captchaInput.dispatchEvent(new Event('input', { bubbles: true }));
        captchaInput.dispatchEvent(new Event('change', { bubbles: true }));
        captchaInput.blur();
        
        console.log('已填写验证码:', captchaInput.value);
        
        return {
          success: true,
          value: captchaInput.value,
          placeholder: captchaInput.placeholder
        };
      } else {
        console.log('未找到验证码输入框');
        return { success: false };
      }
    }, finalCaptcha);
    
    console.log('验证码输入结果:', inputResult);
    
    await sleep(1000);
    
    console.log('7. 检查所有输入框的值...');
    const allInputs = await page.evaluate(() => {
      const inputs = document.querySelectorAll('input');
      const results = [];
      
      for (const input of inputs) {
        const rect = input.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          results.push({
            type: input.type,
            placeholder: input.placeholder,
            value: input.value || '(空)',
            visible: true
          });
        }
      }
      
      return results;
    });
    
    console.log('可见的输入框:');
    allInputs.forEach((input, i) => {
      console.log(`  [${i}] type="${input.type}" placeholder="${input.placeholder}" value="${input.value}"`);
    });
    
    console.log('8. 检查登录按钮状态...');
    const buttonState = await page.evaluate(() => {
      const btn = document.querySelector('button[type="submit"]');
      if (!btn) return null;
      
      const rect = btn.getBoundingClientRect();
      return {
        disabled: btn.disabled,
        visible: rect.width > 0 && rect.height > 0,
        size: `${rect.width}x${rect.height}`
      };
    });
    
    console.log('登录按钮:', buttonState);
    
    if (buttonState && !buttonState.disabled && buttonState.visible) {
      console.log('9. 点击登录...');
      await page.click('button[type="submit"]');
      
      await sleep(5000);
      
      const currentUrl = page.url();
      console.log('当前 URL:', currentUrl);
      
      const isRedirected = currentUrl.includes('/console') || currentUrl.includes('/agents');
      console.log('是否跳转:', isRedirected ? '是 ✓' : '否 ✗');
      
      if (isRedirected) {
        console.log('\n✓ 登录成功！');
        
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
        await page.screenshot({ path: 'login-failed-final.png', fullPage: true });
      }
    } else {
      console.log('9. 登录按钮不可用，无法点击');
    }
  } else {
    console.log('未找到验证码');
  }
  
  await browser.close();
  console.log('\n=== 测试完成 ===');
  
  process.exit(0);
})();
