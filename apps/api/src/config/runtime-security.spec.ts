import {
  databaseSynchronizeEnabled,
  parseCorsOrigins,
  resolveAdminBootstrap,
  runtimeSwaggerEnabled,
  validateRuntimeSecrets,
} from './runtime-security';

describe('runtime security', () => {
  it('never enables database synchronization in production', () => {
    expect(databaseSynchronizeEnabled({ NODE_ENV: 'production', DB_SYNC: 'true' })).toBe(false);
    expect(databaseSynchronizeEnabled({ NODE_ENV: 'development', DB_SYNC: 'true' })).toBe(true);
  });

  it('requires explicit Swagger enablement', () => {
    expect(runtimeSwaggerEnabled({})).toBe(false);
    expect(runtimeSwaggerEnabled({ OPENFLOWER_SWAGGER_ENABLED: 'true' })).toBe(true);
  });

  it('parses an explicit CORS allowlist', () => {
    expect(parseCorsOrigins({ OPENFLOWER_CORS_ORIGINS: 'http://localhost:12002, https://example.com ' })).toEqual([
      'http://localhost:12002',
      'https://example.com',
    ]);
  });

  it('rejects incomplete or weak administrator bootstrap credentials', () => {
    expect(() => resolveAdminBootstrap({ OPENFLOWER_ADMIN_EMAIL: 'admin@example.com' })).toThrow(/together/);
    expect(() =>
      resolveAdminBootstrap({ OPENFLOWER_ADMIN_EMAIL: 'admin@example.com', OPENFLOWER_ADMIN_PASSWORD: 'short' }),
    ).toThrow(/12 characters/);
  });

  it('requires a non-placeholder JWT secret', () => {
    expect(() => validateRuntimeSecrets({ JWT_SECRET: '' })).toThrow(/JWT_SECRET/);
    expect(() => validateRuntimeSecrets({ JWT_SECRET: 'change-me' })).toThrow(/JWT_SECRET/);
    for (const value of ['replace-with-at-least-24-random-characters', ' CHANGE_ME_BEFORE_USING_THIS ']) {
      expect(() => validateRuntimeSecrets({ JWT_SECRET: value })).toThrow(/JWT_SECRET/);
    }
    expect(() => validateRuntimeSecrets({ JWT_SECRET: 'a-long-random-development-secret' })).not.toThrow();
  });

  it('reads legacy deployment settings while giving explicit current settings precedence', () => {
    expect(runtimeSwaggerEnabled({ OPENMOSAIC_SWAGGER_ENABLED: 'true' })).toBe(true);
    expect(runtimeSwaggerEnabled({ OPENFLOWER_SWAGGER_ENABLED: 'false', OPENMOSAIC_SWAGGER_ENABLED: 'true' })).toBe(false);
    expect(parseCorsOrigins({ OPENMOSAIC_CORS_ORIGINS: 'https://legacy.example' })).toEqual(['https://legacy.example']);
    expect(parseCorsOrigins({ NODE_ENV: 'production', OPENFLOWER_CORS_ORIGINS: '', OPENMOSAIC_CORS_ORIGINS: 'https://legacy.example' })).toEqual([]);
    expect(resolveAdminBootstrap({ OPENMOSAIC_ADMIN_EMAIL: 'admin@example.com', OPENMOSAIC_ADMIN_PASSWORD: 'long-legacy-password' })).toEqual({ email: 'admin@example.com', username: 'admin', password: 'long-legacy-password' });
    expect(() => resolveAdminBootstrap({ OPENFLOWER_ADMIN_EMAIL: 'new@example.com', OPENMOSAIC_ADMIN_PASSWORD: 'long-legacy-password' })).toThrow(/together/);
    expect(resolveAdminBootstrap({ OPENFLOWER_ADMIN_EMAIL: '', OPENFLOWER_ADMIN_PASSWORD: '', OPENMOSAIC_ADMIN_EMAIL: 'admin@example.com', OPENMOSAIC_ADMIN_PASSWORD: 'long-legacy-password' })).toBeNull();
  });

  it('requires a Modelsell credential encryption key in production', () => {
    const jwt = 'a-long-random-production-secret';
    expect(() => validateRuntimeSecrets({ NODE_ENV: 'production', JWT_SECRET: jwt })).toThrow(/MODELSELL_CREDENTIAL_ENCRYPTION_KEY/);
    expect(() => validateRuntimeSecrets({
      NODE_ENV: 'production',
      JWT_SECRET: jwt,
      MODELSELL_CREDENTIAL_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
    })).not.toThrow();
  });
});
