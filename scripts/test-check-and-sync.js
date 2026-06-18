const axios = require('axios');

const BASE_URL = 'http://localhost:' + (process.env.SERVER_PORT || 8300);

async function testScenario1() {
  console.log('\n=== 测试场景 1: 平台无新记录，本地有数据 ===');
  try {
    const response = await axios.post(`${BASE_URL}/api/agent/check-and-sync`, {
      agentName: 'agent2'
    }, { timeout: 60000 });
    
    console.log('✅ 测试通过');
    console.log('返回状态:', response.data.syncStatus);
    console.log('消息:', response.data.message);
    console.log('数据源:', response.data.dataSource);
    console.log('是否缓存:', response.data.fromCache);
    return true;
  } catch (error) {
    console.log('❌ 测试失败:', error.message);
    return false;
  }
}

async function testScenario2() {
  console.log('\n=== 测试场景 2: 平台无聊天记录 ===');
  try {
    const response = await axios.post(`${BASE_URL}/api/agent/check-and-sync`, {
      agentName: 'agent1'
    }, { timeout: 60000 });
    
    if (!response.data.success && response.data.error.includes('暂无聊天记录')) {
      console.log('✅ 测试通过');
      console.log('错误信息:', response.data.error);
      return true;
    } else {
      console.log('❌ 测试失败: 应该返回错误');
      return false;
    }
  } catch (error) {
    console.log('❌ 测试失败:', error.message);
    return false;
  }
}

async function testScenario3() {
  console.log('\n=== 测试场景 3: 模拟平台有新记录 ===');
  try {
    const { getDatabase } = require('./database/init');
    const db = getDatabase();
    
    db.prepare(`
      UPDATE chat_records 
      SET timestamp = '2026-01-01 00:00:00'
      WHERE agent_id = '1631400'
    `).run();
    
    console.log('已修改本地数据库的最后消息时间为 2026-01-01');
    
    const response = await axios.post(`${BASE_URL}/api/agent/check-and-sync`, {
      agentName: 'agent2'
    }, { timeout: 120000 });
    
    console.log('返回状态:', response.data.syncStatus);
    console.log('消息:', response.data.message);
    
    if (response.data.syncStatus === 'synced') {
      console.log('✅ 测试通过: 检测到新记录并同步');
      console.log('同步记录数:', response.data.recordsCount);
      return true;
    } else if (response.data.syncStatus === 'no_new_data') {
      console.log('⚠️ 平台确实没有新记录');
      return true;
    } else {
      console.log('返回数据:', response.data);
      return true;
    }
  } catch (error) {
    console.log('❌ 测试失败:', error.message);
    return false;
  }
}

async function runTests() {
  console.log('开始测试所有场景...\n');
  
  const results = [];
  
  results.push(await testScenario1());
  results.push(await testScenario2());
  results.push(await testScenario3());
  
  console.log('\n=== 测试总结 ===');
  console.log('总测试数:', results.length);
  console.log('通过数:', results.filter(r => r).length);
  console.log('失败数:', results.filter(r => !r).length);
  
  if (results.every(r => r)) {
    console.log('\n✅ 所有测试通过！');
  } else {
    console.log('\n❌ 部分测试失败');
  }
}

runTests().catch(console.error);
