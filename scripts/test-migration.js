const path = require('path');
const fs = require('fs');

const dbPath = path.join(__dirname, 'data', 'xiaozhi.db');
if (fs.existsSync(dbPath)) {
  const walPath = dbPath + '-wal';
  const shmPath = dbPath + '-shm';
  fs.unlinkSync(dbPath);
  if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
  if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath);
  console.log('Cleaned existing database');
}

const stateFile = path.join(__dirname, 'data', '.migration-state.json');
if (fs.existsSync(stateFile)) {
  fs.unlinkSync(stateFile);
  console.log('Cleaned migration state');
}

const { initializeDatabase } = require('./database/init');
const initResult = initializeDatabase({ verbose: true });
console.log('Database initialized:', initResult.success);

const migration = require('./database/migrate');

console.log('\n=== Testing scanDataFiles ===');
const scannedFiles = migration.scanDataFiles();
console.log('Agent files:', scannedFiles.agentFiles.length);
console.log('Analysis files:', scannedFiles.analysisFiles.length);
console.log('Session file:', scannedFiles.sessionFile ? 'found' : 'not found');

console.log('\n=== Testing runMigration ===');
const migrationResult = migration.runMigration({ verbose: true });
console.log('Migration success:', migrationResult.success);
console.log('Agent files migrated:', migrationResult.agentFiles.migrated);
console.log('Agent files skipped:', migrationResult.agentFiles.skipped);
console.log('Analysis files migrated:', migrationResult.analysisFiles.migrated);
console.log('Session migrated:', migrationResult.session.migrated);
console.log('Errors:', migrationResult.errors);

console.log('\n=== Testing getMigrationStatus ===');
const status = migration.getMigrationStatus();
console.log('State:', status.state);
console.log('Database stats:', status.database);
console.log('Pending files:', status.pendingFiles);

console.log('\n=== Testing verifyMigration ===');
const verifyResult = migration.verifyMigration();
console.log('Verification success:', verifyResult.success);
console.log('Checks:', verifyResult.checks.length);
console.log('Errors:', verifyResult.errors);

console.log('\n=== Testing incremental migration ===');
const secondRun = migration.runMigration();
console.log('Second run success:', secondRun.success);
console.log('Agent files skipped:', secondRun.agentFiles.skipped);
console.log('Analysis files skipped:', secondRun.analysisFiles.skipped);

console.log('\n=== Testing forced migration ===');
migration.resetMigrationState();
const forcedRun = migration.runMigration({ force: true });
console.log('Forced run success:', forcedRun.success);
console.log('Agent files migrated:', forcedRun.agentFiles.migrated);

console.log('\n=== Migration Test Complete ===');
console.log('All tests passed:', 
  migrationResult.success && 
  verifyResult.success && 
  secondRun.agentFiles.skipped > 0
);
