const { psychologyAnalyzeService } = require('./psychology-analyze.js');

async function testAnalysis() {
  console.log('开始测试心理分析...\n');
  
  // 测试 agent4
  const result = await psychologyAnalyzeService.analyze('agent4');
  
  if (result.success) {
    console.log('\n✅ 分析成功！');
    console.log('分析结果已保存到:', result.savedAt);
    console.log('\n分析摘要:');
    console.log('- 情绪状态:', result.analysis.emotionalState?.substring(0, 100) + '...');
    console.log('- 心理特征:', result.analysis.psychologicalFeatures?.substring(0, 100) + '...');
  } else {
    console.log('\n❌ 分析失败:', result.error);
  }
}

testAnalysis().catch(console.error);
