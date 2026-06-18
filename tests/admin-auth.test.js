const {
  verifyAdminCredentials,
  createAdminToken,
  verifyAdminToken,
  removeAdminToken
} = require('../lib/admin-auth');

describe('lib/admin-auth', () => {
  describe('verifyAdminCredentials', () => {
    it('should return true for correct credentials', () => {
      const result = verifyAdminCredentials(
        process.env.ADMIN_USERNAME || 'admin',
        process.env.ADMIN_PASSWORD || 'admin123'
      );
      expect(result).toBe(true);
    });

    it('should return false for wrong username', () => {
      const result = verifyAdminCredentials('wronguser', 'admin123');
      expect(result).toBe(false);
    });

    it('should return false for wrong password', () => {
      const result = verifyAdminCredentials('admin', 'wrongpass');
      expect(result).toBe(false);
    });

    it('should return false for empty credentials', () => {
      expect(verifyAdminCredentials('', '')).toBe(false);
      expect(verifyAdminCredentials(null, null)).toBe(false);
      expect(verifyAdminCredentials(undefined, undefined)).toBe(false);
    });
  });

  describe('Token management', () => {
    it('should create and verify a valid token', () => {
      const token = createAdminToken();
      expect(token).toBeDefined();
      expect(typeof token).toBe('string');
      expect(token.length).toBeGreaterThan(0);

      const req = {
        headers: { authorization: `Bearer ${token}` },
        query: {}
      };
      const res = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn()
      };
      const next = jest.fn();

      verifyAdminToken(req, res, next);
      expect(next).toHaveBeenCalled();
      expect(res.status).not.toHaveBeenCalled();
    });

    it('should reject missing token with 401', () => {
      const req = { headers: {}, query: {} };
      const res = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn()
      };
      const next = jest.fn();

      verifyAdminToken(req, res, next);
      expect(res.status).toHaveBeenCalledWith(401);
      expect(next).not.toHaveBeenCalled();
    });

    it('should reject invalid token with 401', () => {
      const req = {
        headers: { authorization: 'Bearer invalid-token' },
        query: {}
      };
      const res = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn()
      };
      const next = jest.fn();

      verifyAdminToken(req, res, next);
      expect(res.status).toHaveBeenCalledWith(401);
    });

    it('should remove a token', () => {
      const token = createAdminToken();
      const result = removeAdminToken(token);
      expect(result).toBe(true);

      const req = {
        headers: { authorization: `Bearer ${token}` },
        query: {}
      };
      const res = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn()
      };
      const next = jest.fn();

      verifyAdminToken(req, res, next);
      expect(res.status).toHaveBeenCalledWith(401);
    });

    it('should accept token from query parameter', () => {
      const token = createAdminToken();
      const req = {
        headers: {},
        query: { token }
      };
      const res = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn()
      };
      const next = jest.fn();

      verifyAdminToken(req, res, next);
      expect(next).toHaveBeenCalled();
    });
  });
});
