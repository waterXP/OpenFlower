export const brandDefaults = {
  robotAvatar: '/robot-avatar.svg',
  userDefautlAvatar: '/user-avatar.svg',
  clientLogoPath: '/logo.svg?v=orbit-2',
  darkClientLogoPath: '/logo-dark.svg',
  clientFavoIconPath: '/favicon.svg?v=orbit-2',
};

// Existing installations use /logo.svg as the default avatar in both user and config rows.
export function customBrandImage(value) {
  return value && value !== '/logo.svg' && value !== '/logo.svg?v=orbit-1' ? value : '';
}

export function userAvatar(value) {
  return customBrandImage(value) || brandDefaults.userDefautlAvatar;
}

/**
 * @param {keyof typeof brandDefaults} key
 * @param {Partial<Record<keyof typeof brandDefaults, string>>} config
 */
export function brandImage(key, config = {}) {
  const custom = customBrandImage(config[key]);
  // A single uploaded logo still covers both themes until a dark logo is provided.
  const shared = key === 'darkClientLogoPath' && customBrandImage(config.clientLogoPath);
  return custom || shared || brandDefaults[key];
}
