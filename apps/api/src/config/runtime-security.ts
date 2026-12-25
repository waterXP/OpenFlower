type RuntimeEnvironment = Record<string, string | undefined>;

export interface AdminBootstrap {
  email: string;
  username: string;
  password: string;
}

export function googleOAuthEnabled(env: RuntimeEnvironment = process.env): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim());
}

export function turnstileEnabled(env: RuntimeEnvironment = process.env): boolean {
  return env.OPENFLOWER_TURNSTILE_ENABLED === 'true';
}

export function databaseSynchronizeEnabled(env: RuntimeEnvironment = process.env): boolean {
  return env.NODE_ENV !== 'production' && env.DB_SYNC === 'true';
}

export function runtimeSwaggerEnabled(env: RuntimeEnvironment = process.env): boolean {
  return (env.OPENFLOWER_SWAGGER_ENABLED ?? env.OPENMOSAIC_SWAGGER_ENABLED) === 'true';
}

export function parseCorsOrigins(env: RuntimeEnvironment = process.env): string[] {
  const configured = (env.OPENFLOWER_CORS_ORIGINS ?? env.OPENMOSAIC_CORS_ORIGINS)?.split(',').map((origin) => origin.trim()).filter(Boolean);
  if (configured?.length) return configured;
  return env.NODE_ENV === 'production' ? [] : ['http://localhost:12002', 'http://localhost:5173'];
}

export function resolveAdminBootstrap(env: RuntimeEnvironment = process.env): AdminBootstrap | null {
  // Select the credential pair together; never combine old and new credentials.
  const usesCurrentKeys = env.OPENFLOWER_ADMIN_EMAIL !== undefined || env.OPENFLOWER_ADMIN_PASSWORD !== undefined;
  const email = (usesCurrentKeys ? env.OPENFLOWER_ADMIN_EMAIL : env.OPENMOSAIC_ADMIN_EMAIL)?.trim();
  const password = usesCurrentKeys ? env.OPENFLOWER_ADMIN_PASSWORD : env.OPENMOSAIC_ADMIN_PASSWORD;
  if (!email && !password) return null;
  if (!email || !password) throw new Error('OPENFLOWER_ADMIN_EMAIL and OPENFLOWER_ADMIN_PASSWORD must be provided together.');
  if (password.length < 12) throw new Error('OPENFLOWER_ADMIN_PASSWORD must contain at least 12 characters.');
  const username = env.OPENFLOWER_ADMIN_USERNAME?.trim();
  if (username && !/^.{2,12}$/u.test(username)) {
    throw new Error('OPENFLOWER_ADMIN_USERNAME must contain 2 to 12 characters.');
  }
  return { email, username: username || email.split('@')[0], password };
}

export function validateRuntimeSecrets(env: RuntimeEnvironment = process.env): void {
  const secret = env.JWT_SECRET?.trim();
  if (!secret || /^(?:change[_-]me|replace[_-]with)/i.test(secret) || secret.length < 24) {
    throw new Error('JWT_SECRET must be a non-placeholder secret containing at least 24 characters.');
  }
  resolveAdminBootstrap(env);
  if (env.NODE_ENV === 'production') {
    const modelsellKey = env.MODELSELL_CREDENTIAL_ENCRYPTION_KEY?.trim();
    if (!modelsellKey) throw new Error('MODELSELL_CREDENTIAL_ENCRYPTION_KEY is required in production.');
    const decoded = Buffer.from(modelsellKey, 'base64');
    if (decoded.length !== 32) throw new Error('MODELSELL_CREDENTIAL_ENCRYPTION_KEY must be a base64-encoded 32-byte key.');
  }
}
