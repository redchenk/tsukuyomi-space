export function announcementContent(settings) {
  const announcement = String(settings?.siteAnnouncement || '').trim();
  const popup = String(settings?.visitPopupContent || '').trim();
  // The legacy field was unused on the homepage and seeded with this placeholder.
  // Preserve the current custom notice until an administrator writes an announcement.
  if (announcement === '欢迎访问月读空间' && popup) return popup;
  return announcement || popup;
}
