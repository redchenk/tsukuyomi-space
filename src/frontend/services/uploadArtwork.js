import { authHeaders, apiUrl, getSession, parseResponse } from '../api/client';
import { uploadJson } from '../api/upload-json.mjs';
import { compressImage } from '../utils/image';
import { galleryChanged } from './galleryRevision';
import { uiText } from '../i18n/runtime';

export async function uploadArtwork(file, artwork, progress, stillOpen) {
  const owner = getSession()?.user?.id;
  progress.start(file, '正在压缩图片…');
  const dataUrl = await compressImage(file, { maxWidth: 2200, maxHeight: 1800, quality: 0.86 });
  if (!owner || owner !== getSession()?.user?.id || !stillOpen()) throw new Error(uiText('请先登录'));
  progress.update(null, '正在上传…');
  // Canvas output can differ from the source format. Use the actual
  // extension so the server's file-type check still applies.
  const mimeType = dataUrl.match(/^data:([^;]+)/)?.[1];
  if (mimeType !== 'image/jpeg') throw new Error(uiText('图片上传失败'));
  const fileName = (file.name.replace(/\.[^.]*$/, '') || 'image') + '.jpg';
  const response = await uploadJson(apiUrl, '/api/assets', {
    dataUrl, fileName, mimeType,
    alt: artwork.title, collection: 'gallery', artwork
  }, { headers: authHeaders(), onProgress: progress.update });
  const result = await parseResponse(response);
  if (!result.success || !result.data?.id) throw new Error(result.message || uiText('图片上传失败'));
  galleryChanged();
  return result;
}
