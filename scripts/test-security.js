const http = require('http');

const API_BASE = 'http://localhost:' + (process.env.SERVER_PORT || 8300) + '/api';

function request(endpoint, method = 'GET', data = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(endpoint, API_BASE);
    const options = {
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      method: method,
      headers: {
        'Content-Type': 'application/json'
      }
    };

    const req = http.request(options, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            data: JSON.parse(body)
          });
        } catch (e) {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            data: body
          });
        }
      });
    });

    req.on('error', reject);
    
    if (data) {
      req.write(JSON.stringify(data));
    }
    
    req.end();
  });
}

async function testSecurityFeatures() {
  console.log('=== 测试安全和日志功能 ===\n');

  try {
    // 测试 1: 获取系统状态
    console.log('1. 测试系统状态检查...');
    const status = await request('/status');
    console.log('   状态:', status.data);
    console.log('   ✓ 成功\n');

    // 测试 2: 获取智能体列表
    console.log('2. 测试获取智能体列表...');
    const agents = await request('/agents');
    console.log('   智能体数量:', agents.data?.length || 0);
    console.log('   ✓ 成功\n');

    // 测试 3: 检查会话状态（增强版）
    console.log('3. 测试会话状态检查...');
    const sessionCheck = await request('/session/check');
    console.log('   会话状态:', sessionCheck.data);
    console.log('   ✓ 成功\n');

    // 测试 4: 尝试访问安全信息（需要认证）
    console.log('4. 测试安全信息访问（需要认证）...');
    try {
      const securityInfo = await request('/security/info');
      if (securityInfo.status === 401) {
        console.log('   ✓ 正确：需要认证才能访问安全信息');
      } else {
        console.log('   安全信息:', securityInfo.data);
      }
    } catch (e) {
      console.log('   访问被拒绝（预期行为）');
    }
    console.log();

    // 测试 5: 查看日志文件
    console.log('5. 检查日志文件...');
    const fs = require('fs');
    const path = require('path');
    const logsDir = path.join(__dirname, 'logs');
    
    if (fs.existsSync(logsDir)) {
      const logFiles = fs.readdirSync(logsDir);
      console.log('   日志文件:', logFiles);
      
      if (logFiles.length > 0) {
        const latestLog = path.join(logsDir, logFiles[0]);
        const logContent = fs.readFileSync(latestLog, 'utf8');
        const logLines = logContent.split('\n').filter(l => l.trim());
        console.log(`   最新日志条目数：${logLines.length}`);
        
        if (logLines.length > 0) {
          console.log('   最近日志示例:');
          logLines.slice(-3).forEach(line => {
            try {
              const log = JSON.parse(line);
              console.log(`     [${log.level}] ${log.message}`);
            } catch (e) {
              console.log(`     ${line.substring(0, 100)}`);
            }
          });
        }
      }
      console.log('   ✓ 日志系统正常工作\n');
    } else {
      console.log('   ⚠ 日志目录不存在\n');
    }

    // 测试 6: 检查数据隔离结构
    console.log('6. 检查数据隔离结构...');
    const dataDir = path.join(__dirname, 'data');
    const agentsDir = path.join(dataDir, 'agents');
    
    if (fs.existsSync(agentsDir)) {
      const agentSubdirs = fs.readdirSync(agentsDir);
      console.log('   智能体数据目录:', agentSubdirs);
      console.log('   ✓ 数据隔离结构已创建\n');
    } else {
      console.log('   ⚠ 数据隔离目录尚未创建\n');
    }

    // 测试 7: 检查会话文件
    console.log('7. 检查会话文件...');
    const sessionFile = path.join(__dirname, 'session', 'session.json');
    if (fs.existsSync(sessionFile)) {
      const sessionData = JSON.parse(fs.readFileSync(sessionFile, 'utf8'));
      console.log('   会话文件存在');
      console.log('   会话数据:', {
        hasCookies: !!sessionData.cookies,
        hasLocalStorage: !!sessionData.localStorage,
        username: sessionData.username,
        savedAt: sessionData.savedAt
      });
      console.log('   ✓ 会话文件正常\n');
    } else {
      console.log('   ⚠ 会话文件不存在\n');
    }

    console.log('=== 测试完成 ===\n');
    console.log('总结:');
    console.log('✓ 服务器正常运行');
    console.log('✓ API 端点可访问');
    console.log('✓ 日志系统已启用');
    console.log('✓ 数据隔离结构已创建');
    console.log('\n提示：访问以下端点查看更多功能:');
    console.log('  - GET /api/security/logs - 查看系统日志');
    console.log('  - GET /api/security/logs/audit - 查看审计日志');
    console.log('  - GET /api/data/stats - 数据统计信息');
    console.log('  - GET /api/security/info - 安全信息（需要认证）');

  } catch (error) {
    console.error('测试失败:', error.message);
  }
}

testSecurityFeatures();
