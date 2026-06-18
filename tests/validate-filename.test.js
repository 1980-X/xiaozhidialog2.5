function validateFileName(fileName) {
  if (!fileName || typeof fileName !== 'string') return false;
  if (fileName.includes('..')) return false;
  if (fileName.includes('\\')) return false;
  if (/^[a-zA-Z]:/.test(fileName)) return false;
  if (fileName.startsWith('/')) return false;
  if (!/^[a-zA-Z0-9_\-.\u4e00-\u9fff]+$/.test(fileName)) return false;
  return true;
}

describe('validateFileName', () => {
  it('should accept valid filenames', () => {
    expect(validateFileName('agent1_latest.json')).toBe(true);
    expect(validateFileName('data-2024.txt')).toBe(true);
    expect(validateFileName('report_v2.csv')).toBe(true);
    expect(validateFileName('青少年心伴_latest.json')).toBe(true);
  });

  it('should reject path traversal attempts', () => {
    expect(validateFileName('../../.env')).toBe(false);
    expect(validateFileName('..\\..\\.env')).toBe(false);
    expect(validateFileName('../config')).toBe(false);
  });

  it('should reject absolute paths', () => {
    expect(validateFileName('/etc/passwd')).toBe(false);
    expect(validateFileName('C:\\Windows\\System32')).toBe(false);
  });

  it('should reject null/undefined/empty', () => {
    expect(validateFileName(null)).toBe(false);
    expect(validateFileName(undefined)).toBe(false);
    expect(validateFileName('')).toBe(false);
    expect(validateFileName(123)).toBe(false);
  });

  it('should reject filenames with special characters', () => {
    expect(validateFileName('file;rm -rf')).toBe(false);
    expect(validateFileName('file|command')).toBe(false);
    expect(validateFileName('file$(cmd)')).toBe(false);
  });
});
