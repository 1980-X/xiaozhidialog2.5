const puppeteer = require('puppeteer');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  console.log('=== 查找验证码输入框和登录按钮 ===\n');
  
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
  
  console.log('查找页面上所有按钮和输入框...\n');
  
  const elements = await page.evaluate(() => {
    const results = {
      buttons: [],
      inputs: [],
      forms: []
    };
    
    // 查找所有按钮
    const allButtons = document.querySelectorAll('button, [role="button"], [onclick]');
    allButtons.forEach((btn, i) => {
      const rect = btn.getBoundingClientRect();
      const text = btn.textContent?.trim() || '';
      if (rect.width > 0 || rect.height > 0 || text.includes('登录')) {
        results.buttons.push({
          index: i,
          tag: btn.tagName,
          type: btn.type,
          id: btn.id,
          text: text.substring(0, 30),
          className: btn.className?.substring(0, 80),
          rect: rect.width > 0 ? {
            x: rect.left,
            y: rect.top,
            width: rect.width,
            height: rect.height
          } : null,
          disabled: btn.disabled,
          visible: rect.width > 0 && rect.height > 0
        });
      }
    });
    
    // 查找所有输入框
    const allInputs = document.querySelectorAll('input');
    allInputs.forEach((input, i) => {
      const rect = input.getBoundingClientRect();
      results.inputs.push({
        index: i,
        type: input.type,
        id: input.id,
        name: input.name,
        placeholder: input.placeholder,
        value: input.value ? input.value.substring(0, 20) : '',
        rect: rect.width > 0 ? {
          x: rect.left,
          y: rect.top,
          width: rect.width,
          height: rect.height
        } : null,
        visible: rect.width > 0 && rect.height > 0
      });
    });
    
    // 查找所有 form
    const allForms = document.querySelectorAll('form');
    allForms.forEach((form, i) => {
      const rect = form.getBoundingClientRect();
      results.forms.push({
        index: i,
        id: form.id,
        action: form.action,
        method: form.method,
        children: form.children.length,
        rect: rect.width > 0 ? {
          x: rect.left,
          y: rect.top,
          width: rect.width,
          height: rect.height
        } : null
      });
    });
    
    return results;
  });
  
  console.log('找到的按钮:', elements.buttons.length);
  elements.buttons.forEach((btn, i) => {
    console.log(`  [${i}] <${btn.tag}> "${btn.text}" (${btn.type}) disabled=${btn.disabled} visible=${btn.visible}`);
    if (btn.rect) {
      console.log(`      位置：${btn.rect.x}x${btn.rect.y} 大小：${btn.rect.width}x${btn.rect.height}`);
    }
  });
  
  console.log('\n找到的输入框:', elements.inputs.length);
  elements.inputs.forEach((input, i) => {
    console.log(`  [${i}] <input type="${input.type}"> "${input.placeholder}" id="${input.id}" visible=${input.visible}`);
    if (input.rect) {
      console.log(`      位置：${input.rect.x}x${input.rect.y} 大小：${input.rect.width}x${input.rect.height}`);
    }
  });
  
  console.log('\n找到的 form:', elements.forms.length);
  elements.forms.forEach((form, i) => {
    console.log(`  [${i}] <form> id="${form.id}" action="${form.action}" children=${form.children}`);
    if (form.rect) {
      console.log(`      位置：${form.rect.x}x${form.rect.y} 大小：${form.rect.width}x${form.rect.height}`);
    }
  });
  
  console.log('\n截取完整页面...');
  await page.screenshot({ path: 'full-login-page.png', fullPage: true });
  
  await browser.close();
  console.log('\n=== 完成 ===');
  
  process.exit(0);
})();
