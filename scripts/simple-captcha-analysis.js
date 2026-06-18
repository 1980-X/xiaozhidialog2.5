const puppeteer = require('puppeteer');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  console.log('=== 分析验证码 ===\n');
  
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
  
  console.log('切换到用户名模式...');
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
  
  console.log('填写账号密码...');
  await page.type('#form_item_username', 'kaizz', { delay: 50 });
  await page.type('#form_item_password', '123456', { delay: 50 });
  
  await sleep(1000);
  
  console.log('查找验证码相关元素...\n');
  
  const result = await page.evaluate(() => {
    const results = {
      images: [],
      inputs: [],
      captchaImage: null
    };
    
    // 查找所有图片
    const images = document.querySelectorAll('img');
    images.forEach((img, i) => {
      const rect = img.getBoundingClientRect();
      const src = img.src || '';
      
      if (rect.width > 0 && rect.height > 0) {
        const imgInfo = {
          index: i,
          src: src.length > 200 ? src.substring(0, 200) + '...' : src,
          width: rect.width,
          height: rect.height,
          isCaptcha: src.includes('captcha') || src.includes('verify') || src.includes('code') || src.startsWith('blob:')
        };
        results.images.push(imgInfo);
        
        if (imgInfo.isCaptcha && rect.width > 50 && rect.height > 20) {
          results.captchaImage = {
            src: src,
            x: rect.left,
            y: rect.top,
            width: rect.width,
            height: rect.height
          };
        }
      }
    });
    
    // 查找所有输入框
    const inputs = document.querySelectorAll('input');
    inputs.forEach((input, i) => {
      const rect = input.getBoundingClientRect();
      const placeholder = input.placeholder || '';
      
      if (rect.width > 0 && rect.height > 0) {
        results.inputs.push({
          index: i,
          id: input.id,
          type: input.type,
          placeholder: placeholder,
          width: rect.width,
          height: rect.height,
          isCaptcha: placeholder.includes('验证码')
        });
      }
    });
    
    return results;
  });
  
  console.log('找到图片:', result.images.length);
  result.images.forEach((img, i) => {
    console.log(`  [${i}] ${img.width}x${img.height} 验证码：${img.isCaptcha ? '是' : '否'}`);
    if (img.isCaptcha) {
      console.log(`      src: ${img.src}`);
    }
  });
  
  console.log('\n找到输入框:', result.inputs.length);
  result.inputs.forEach((input, i) => {
    console.log(`  [${i}] id="${input.id}" type="${input.type}" placeholder="${input.placeholder}"`);
  });
  
  console.log('\n验证码图片:', result.captchaImage ? '找到' : '未找到');
  if (result.captchaImage) {
    console.log('  位置:', result.captchaImage.x, 'x', result.captchaImage.y);
    console.log('  大小:', result.captchaImage.width, 'x', result.captchaImage.height);
    console.log('  src:', result.captchaImage.src.substring(0, 200));
  }
  
  console.log('\n截取登录区域...');
  await page.screenshot({ 
    path: 'login-analysis.png',
    clip: { x: 730, y: 104, width: 460, height: 466 }
  });
  
  if (result.captchaImage) {
    console.log('截取验证码图片...');
    try {
      await page.screenshot({
        path: 'captcha.png',
        clip: {
          x: Math.round(result.captchaImage.x),
          y: Math.round(result.captchaImage.y),
          width: Math.round(result.captchaImage.width),
          height: Math.round(result.captchaImage.height)
        }
      });
      console.log('验证码截图已保存');
    } catch (e) {
      console.log('截图失败:', e.message);
    }
  }
  
  await browser.close();
  console.log('\n=== 完成 ===');
  
  process.exit(0);
})();
