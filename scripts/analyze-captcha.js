const puppeteer = require('puppeteer');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  console.log('=== 详细分析验证码区域 ===\n');
  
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
  
  console.log('\n4. 查找所有可能的验证码相关元素...');
  const captchaElements = await page.evaluate(() => {
    const allElements = document.querySelectorAll('*');
    const results = [];
    
    for (const el of allElements) {
      const rect = el.getBoundingClientRect();
      const text = el.textContent?.trim() || '';
      const tagName = el.tagName;
      const className = el.className || '';
      
      if (tagName === 'IMG' || text.includes('验证码') || (className && (className.includes('captcha') || className.includes('verify')))) {
        results.push({
          tag: tagName,
          id: el.id || null,
          className: className.substring(0, 100),
          text: text.substring(0, 50),
          src: el.src || null,
          rect: rect.width > 0 && rect.height > 0 ? {
            x: rect.left,
            y: rect.top,
            width: rect.width,
            height: rect.height
          } : null,
          visible: rect.width > 0 && rect.height > 0
        });
      }
    }
    
    return results;
  });
  
  console.log('找到相关元素:', captchaElements.length);
  captchaElements.forEach((el, i) => {
    console.log(`  [${i}] <${el.tag}> "${el.text}" visible=${el.visible}`);
    if (el.rect) {
      console.log(`      位置：${el.rect.x}x${el.rect.y} 大小：${el.rect.width}x${el.rect.height}`);
    }
    if (el.src && el.src.length > 10) {
      console.log(`      src: ${el.src.substring(0, 100)}...`);
    }
  });
  
  console.log('\n5. 查找验证码图片...');
  const captchaImageInfo = await page.evaluate(() => {
    const images = document.querySelectorAll('img');
    for (const img of images) {
      const rect = img.getBoundingClientRect();
      const src = img.src || '';
      
      if (rect.width > 50 && rect.height > 20 && (src.includes('captcha') || src.includes('verify') || src.includes('code') || src.startsWith('blob:'))) {
        return {
          found: true,
          src: src,
          rect: {
            x: rect.left,
            y: rect.top,
            width: rect.width,
            height: rect.height
          },
          visible: true
        };
      }
    }
    
    return { found: false };
  });
  
  console.log('验证码图片:', captchaImageInfo);
  
  console.log('\n6. 查找验证码输入框...');
  const captchaInputInfo = await page.evaluate(() => {
    const inputs = document.querySelectorAll('input');
    for (const input of inputs) {
      const placeholder = input.placeholder || '';
      const rect = input.getBoundingClientRect();
      
      if (placeholder.includes('验证码')) {
        const parent = input.parentElement;
        const parentRect = parent ? parent.getBoundingClientRect() : null;
        
        return {
          found: true,
          id: input.id,
          placeholder: placeholder,
          rect: {
            x: rect.left,
            y: rect.top,
            width: rect.width,
            height: rect.height
          },
          parentRect: parentRect ? {
            x: parentRect.left,
            y: parentRect.top,
            width: parentRect.width,
            height: parentRect.height
          } : null,
          visible: rect.width > 0 && rect.height > 0
        };
      }
    }
    
    return { found: false };
  });
  
  console.log('验证码输入框:', captchaInputInfo);
  
  console.log('\n7. 截取完整登录区域...');
  await page.screenshot({ 
    path: 'login-full.png',
    clip: { x: 730, y: 104, width: 460, height: 466 }
  });
  console.log('截图已保存：login-full.png');
  
  if (captchaImageInfo.found && captchaImageInfo.rect) {
    console.log('\n8. 截取验证码图片...');
    try {
      const rect = captchaImageInfo.rect;
      await page.screenshot({
        path: 'captcha-image.png',
        clip: {
          x: Math.round(rect.x),
          y: Math.round(rect.y),
          width: Math.round(rect.width),
          height: Math.round(rect.height)
        }
      });
      console.log('验证码截图已保存：captcha-image.png');
    } catch (error) {
      console.log('截图失败:', error.message);
    }
  }
  
  await browser.close();
  console.log('\n=== 分析完成 ===');
  
  process.exit(0);
})();
