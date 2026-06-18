const fs = require('fs');
const path = require('path');
const { SessionManager } = require('../session-manager');

describe('SessionManager', () => {
  const testSessionDir = path.join(__dirname, 'fixtures', 'test-session');

  afterEach(() => {
    try {
      if (fs.existsSync(testSessionDir)) {
        fs.rmSync(testSessionDir, { recursive: true, force: true });
      }
    } catch (e) {}
  });

  describe('destroySession', () => {
    it('should not throw when session file does not exist', () => {
      const sm = new SessionManager();
      sm.sessionDir = testSessionDir;
      sm.sessionFile = path.join(testSessionDir, 'session.json');
      expect(() => sm.destroySession()).not.toThrow();
    });

    it('should delete session file when it exists', () => {
      if (!fs.existsSync(testSessionDir)) {
        fs.mkdirSync(testSessionDir, { recursive: true });
      }
      const sessionFile = path.join(testSessionDir, 'session.json');
      fs.writeFileSync(sessionFile, JSON.stringify({
        userId: 'test-user',
        sessionId: 'test-session-id',
        username: 'testuser'
      }));

      expect(fs.existsSync(sessionFile)).toBe(true);
      const sm = new SessionManager();
      sm.sessionDir = testSessionDir;
      sm.sessionFile = sessionFile;
      sm.destroySession();
      expect(fs.existsSync(sessionFile)).toBe(false);
    });

    it('should not call getSession (no infinite recursion)', () => {
      if (!fs.existsSync(testSessionDir)) {
        fs.mkdirSync(testSessionDir, { recursive: true });
      }
      const sessionFile = path.join(testSessionDir, 'session.json');
      fs.writeFileSync(sessionFile, JSON.stringify({
        userId: 'test-user',
        sessionId: 'test-session-id',
        username: 'testuser'
      }));

      const sm = new SessionManager();
      sm.sessionDir = testSessionDir;
      sm.sessionFile = sessionFile;
      const getSessionSpy = jest.spyOn(sm, 'getSession');
      sm.destroySession();
      expect(getSessionSpy).not.toHaveBeenCalled();
      getSessionSpy.mockRestore();
    });
  });
});
