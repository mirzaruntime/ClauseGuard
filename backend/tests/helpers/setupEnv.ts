/**
 * Loaded by Jest before any module under test. Guarantees a valid, non-secret
 * environment. Jest may only run through runSafeJest, which provides an
 * upload directory created and marked for this exact test process.
 */
process.env.NODE_ENV = 'test';
process.env.PORT = '4999';
// Unit tests do not need MongoDB. DB integration tests connect only through
// the explicitly validated TEST_MONGODB_URI in database.ts.
delete process.env.MONGODB_URI;
process.env.JWT_SECRET =
  process.env.JWT_SECRET ?? 'test-only-secret-value-that-is-long-enough-1234567890';
process.env.JWT_EXPIRES_IN = '1h';
process.env.BCRYPT_SALT_ROUNDS = '8';
process.env.LOG_LEVEL = 'silent';
process.env.SCHEDULER_ENABLED = 'false';
process.env.CORS_ORIGIN = '*';
process.env.FRONTEND_URL = 'http://localhost:5173';
// Configuration-dependent tests need the email channel enabled. The Jest-wide
// network guard blocks external requests even if a test reaches the real sender.
process.env.RESEND_API_KEY = 're_test_only_no_delivery';
process.env.EMAIL_FROM = 'ClauseGuard Test <test@example.invalid>';
delete process.env.GEMINI_API_KEY;

export {};
