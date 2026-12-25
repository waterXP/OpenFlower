// Also loaded by the offline deployment check under Node 24. Keep this dependency-free.
export function httpsOrigin(name: string, value: string): string {
  const url = URL.parse(value);
  if (!url || url.protocol !== 'https:' || (value !== url.origin && value !== url.origin + '/')) {
    throw new Error(name + ' must be an HTTPS origin, e.g. https://media.example.com');
  }
  return url.origin;
}

export function deploymentOss(env = process.env) {
  if (!env.OPENFLOWER_OSS_ENABLED || env.OPENFLOWER_OSS_ENABLED === 'false') return null;
  if (env.OPENFLOWER_OSS_ENABLED !== 'true') throw new Error('OPENFLOWER_OSS_ENABLED must be true or false');
  const internal = env.OPENFLOWER_OSS_INTERNAL || 'false';
  if (internal !== 'true' && internal !== 'false') throw new Error('OPENFLOWER_OSS_INTERNAL must be true or false');
  const region = env.OPENFLOWER_OSS_REGION?.trim();
  const bucket = env.OPENFLOWER_OSS_BUCKET?.trim();
  const accessKeyId = env.OPENFLOWER_OSS_ACCESS_KEY_ID?.trim();
  const accessKeySecret = env.OPENFLOWER_OSS_ACCESS_KEY_SECRET?.trim();
  if (!region || !/^oss-[a-z0-9]+(?:-[a-z0-9]+)+$/.test(region) || region.endsWith('-internal')) {
    throw new Error('OPENFLOWER_OSS_REGION must be a region like oss-cn-hangzhou');
  }
  if (!bucket || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) throw new Error('Invalid OPENFLOWER_OSS_BUCKET');
  if (!accessKeyId) throw new Error('Missing OPENFLOWER_OSS_ACCESS_KEY_ID');
  if (!accessKeySecret) throw new Error('Missing OPENFLOWER_OSS_ACCESS_KEY_SECRET');
  const origin = env.OPENFLOWER_OSS_ORIGIN ? httpsOrigin('OPENFLOWER_OSS_ORIGIN', env.OPENFLOWER_OSS_ORIGIN) : '';
  const cdnOrigin = env.OPENFLOWER_CDN_ORIGIN ? httpsOrigin('OPENFLOWER_CDN_ORIGIN', env.OPENFLOWER_CDN_ORIGIN) : '';
  return { region, bucket, accessKeyId, accessKeySecret, origin, cdnOrigin, internal: internal === 'true' };
}
