import { readPreference, writePreference } from '../services/preferences.mjs';

const ASSET_BASE_KEY = 'tsukuyomi_public_asset_base_url';
const storedAssetBase = readPreference(ASSET_BASE_KEY);
const rawAssetBase = (import.meta.env.VITE_PUBLIC_ASSET_BASE_URL || storedAssetBase || '').trim();
let assetBase = rawAssetBase.replace(/\/+$/, '');

if (typeof window !== 'undefined') {
  window.TSUKUYOMI_ASSET_BASE_URL = assetBase;
}

export function assetUrl(path) {
  const normalizedPath = String(path || '');
  if (!assetBase || !normalizedPath.startsWith('/')) return normalizedPath;
  return `${assetBase}${normalizedPath}`;
}

export function setPublicAssetBaseUrl(value) {
  assetBase = String(value || '').trim().replace(/\/+$/, '');
  if (typeof window !== 'undefined') {
    window.TSUKUYOMI_ASSET_BASE_URL = assetBase;
  }
  writePreference(ASSET_BASE_KEY, assetBase || undefined);
}
