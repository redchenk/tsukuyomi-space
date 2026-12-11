import sourceMediaNames from './sourceMediaNames.json' with { type: 'json' };


const normalizeMediaName = (name = '') => name
  .replace(/\.[^.]+$/, '')
  .normalize('NFKC')
  .toLocaleLowerCase()
  .replace(/[\p{P}\p{S}\s]/gu, '');

const sourceMediaByKey = new Map(
  Object.entries(sourceMediaNames).map(([asset, name]) => [normalizeMediaName(name), asset])
);

export function findSourceMedia(fileName) {
  const assetFileName = sourceMediaByKey.get(normalizeMediaName(fileName));
  return assetFileName ? `/assets/images/wiki/content/${assetFileName}` : null;
}

export const sourceMediaCount = sourceMediaByKey.size;
