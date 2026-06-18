const puppeteer = require('puppeteer');
const { autoLoginService } = require('./auto-login.js');

(async () => {
  console.log('=== 验证当前登录状态 ===\n');
  
  const status = await autoLoginService.getStatus();
  console.log('当前登录状态:', status);
  
  if (status.isLoggedIn) {
    console.log('\n✓ 已经登录，用户名:', status.username);
    console.log('会话剩余时间:', status.sessionExpiresFormatted);
  } else {
    console.log('\n✗ 未登录或会话已过期');
    console.log('错误原因:', status.sessionError);
    console.log('\n尝试自动重新登录...');
    
    const loginResult = await autoLoginService.relogin();
    console.log('登录结果:', loginResult);
  }
  
  process.exit(0);
})();
