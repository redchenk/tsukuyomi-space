// Keep the early Hub preload and the rendered portrait on the same URL.
// The image is cover-cropped, so account for its height as well as width.
export const compactPortrait = '(max-width: 960px) and (max-resolution: 1.1dppx), (max-width: 430px) and (max-resolution: 1.5dppx)';
export const largePortrait = '(min-width: 768px) and (min-resolution: 1.45dppx), (min-width: 1880px), (min-width: 560px) and (min-resolution: 2dppx)';
export function portraitSize(small, large) {
  const net = navigator.connection;
  if (net?.saveData || ['slow-2g', '2g'].includes(net?.effectiveType) || small) return 'small';
  return large ? 'original' : 'medium';
}
