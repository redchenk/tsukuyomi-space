/**
 * Copyright(c) Live2D Inc. All rights reserved.
 *
 * Use of this source code is governed by the Live2D Open Software license
 * that can be found at https://www.live2d.com/eula/live2d-open-software-license-agreement_en.html.
 */

import { csmVector, iterator } from '@framework/type/csmvector';
import { LAppGlManager } from './lappglmanager';

function shouldUseMipmaps(): boolean {
  return true;
}

const textureLoadMaxAttempts = 3;
const textureLoadTimeoutMs = 35000;
const textureRetryDelayMs = 750;

function textureAttemptUrl(fileName: string, attempt: number): string {
  if (attempt === 0) return fileName;
  const url = new URL(fileName, window.location.href);
  url.searchParams.set('_live2d_texture_retry', String(attempt));
  return url.href;
}

function loadTextureImage(
  fileName: string,
  signal: AbortSignal,
  usePremultiply: boolean,
  onLoad: (img: HTMLImageElement | ImageBitmap) => void,
  onError?: (error: Error) => void
): void {
  const loadAttempt = (attempt: number): void => {
    if (signal.aborted) return;
    const url = textureAttemptUrl(fileName, attempt);
    const img = new Image();
    const request = new AbortController();
    let objectUrl: string | undefined;
    let settled = false;
    let timeoutId = 0;
    const finish = (callback: () => void): void => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      signal.removeEventListener('abort', cancel);
      request.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      callback();
    };
    const cancel = () => finish(() => img.removeAttribute('src'));
    signal.addEventListener('abort', cancel, { once: true });
    const retryOrFail = (): void => finish(() => {
      if (attempt + 1 < textureLoadMaxAttempts) {
        window.setTimeout(
          () => loadAttempt(attempt + 1),
          textureRetryDelayMs * (attempt + 1)
        );
        return;
      }
      onError?.(new Error(`Failed to load Live2D texture: ${fileName}`));
    });
    timeoutId = window.setTimeout(retryOrFail, textureLoadTimeoutMs);

    img.addEventListener('load', () => finish(() => onLoad(img)), {
      once: true,
      passive: true
    });
    img.addEventListener('error', retryOrFail, { once: true, passive: true });
    // Decoding a pair of 4096px WebP atlases in texImage2D stalls the opening
    // doors. A Blob lets the decoder work off the rendering thread. WebGL
    // ignores UNPACK_PREMULTIPLY_ALPHA_WEBGL for bitmaps, so set it here.
    if (!usePremultiply || typeof createImageBitmap !== 'function') {
      img.src = url;
      return;
    }
    const decode = async (): Promise<void> => {
      let bitmap: ImageBitmap;
      let blob: Blob | undefined;
      try {
        const response = await fetch(url, { signal: request.signal });
        if (!response.ok) return retryOrFail();
        blob = await response.blob();
        if (settled) return;
        bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'premultiply' });
      } catch {
        if (settled) return;
        if (!blob) return retryOrFail();
        // Some WebViews decode WebP only through <img>. Reuse these exact bytes.
        objectUrl = URL.createObjectURL(blob);
        img.src = objectUrl;
        return;
      }
      try {
        finish(() => onLoad(bitmap));
      } finally {
        // A decode can finish after navigation, a timeout or context loss.
        bitmap.close();
      }
    };
    void decode();
  };

  loadAttempt(0);
}

/**
 * テクスチャ管理クラス
 * 画像読み込み、管理を行うクラス。
 */
export class LAppTextureManager {
  private readonly lifetime = new AbortController();

  /**
   * コンストラクタ
   */
  public constructor() {
    this._textures = new csmVector<TextureInfo>();
  }

  /**
   * 解放する。
   */
  public release(): void {
    this.lifetime.abort();
    if (!this._textures || !this._glManager?.getGl()) return;
    for (
      let ite: iterator<TextureInfo> = this._textures.begin();
      ite.notEqual(this._textures.end());
      ite.preIncrement()
    ) {
      this._glManager.getGl().deleteTexture(ite.ptr().id);
    }
    this._textures = null;
  }

  /**
   * 画像読み込み
   *
   * @param fileName 読み込む画像ファイルパス名
   * @param usePremultiply Premult処理を有効にするか
   * @return 画像情報、読み込み失敗時はnullを返す
   */
  public createTextureFromPngFile(
    fileName: string,
    usePremultiply: boolean,
    callback: (textureInfo: TextureInfo) => void,
    onError?: (error: Error) => void
  ): void {
    if (!this._textures || !this._glManager?.getGl()) return;
    // search loaded texture already
    for (
      let ite: iterator<TextureInfo> = this._textures.begin();
      ite.notEqual(this._textures.end());
      ite.preIncrement()
    ) {
      if (
        ite.ptr().fileName == fileName &&
        ite.ptr().usePremultply == usePremultiply
      ) {
        const textureInfo = ite.ptr();
        queueMicrotask(() => {
          if (!this.lifetime.signal.aborted) callback(textureInfo);
        });
        return;
      }
    }

    // データのオンロードをトリガーにする
    loadTextureImage(
      fileName,
      this.lifetime.signal,
      usePremultiply,
      (img): void => {
        // テクスチャオブジェクトの作成
        if (!this._textures || !this._glManager?.getGl()) return;
        const tex: WebGLTexture = this._glManager.getGl().createTexture();

        // テクスチャを選択
        this._glManager
          .getGl()
          .bindTexture(this._glManager.getGl().TEXTURE_2D, tex);

        const useMipmaps = shouldUseMipmaps();

        // テクスチャにピクセルを書き込む
        this._glManager
          .getGl()
          .texParameteri(
            this._glManager.getGl().TEXTURE_2D,
            this._glManager.getGl().TEXTURE_MIN_FILTER,
            useMipmaps
              ? this._glManager.getGl().LINEAR_MIPMAP_LINEAR
              : this._glManager.getGl().LINEAR
          );
        this._glManager
          .getGl()
          .texParameteri(
            this._glManager.getGl().TEXTURE_2D,
            this._glManager.getGl().TEXTURE_MAG_FILTER,
            this._glManager.getGl().LINEAR
          );

        // Premult処理を行わせる
        if (usePremultiply) {
          this._glManager
            .getGl()
            .pixelStorei(
              this._glManager.getGl().UNPACK_PREMULTIPLY_ALPHA_WEBGL,
              1
            );
        }

        // テクスチャにピクセルを書き込む
        this._glManager
          .getGl()
          .texImage2D(
            this._glManager.getGl().TEXTURE_2D,
            0,
            this._glManager.getGl().RGBA,
            this._glManager.getGl().RGBA,
            this._glManager.getGl().UNSIGNED_BYTE,
            img
          );

        if (useMipmaps) {
          this._glManager
            .getGl()
            .generateMipmap(this._glManager.getGl().TEXTURE_2D);
        }

        // テクスチャをバインド
        this._glManager
          .getGl()
          .bindTexture(this._glManager.getGl().TEXTURE_2D, null);

        const textureInfo: TextureInfo = new TextureInfo();
        if (textureInfo != null) {
          textureInfo.fileName = fileName;
          textureInfo.width = img.width;
          textureInfo.height = img.height;
          textureInfo.id = tex;
          textureInfo.usePremultply = usePremultiply;
          if (this._textures != null) {
            this._textures.pushBack(textureInfo);
          }
        }

        callback(textureInfo);
      },
      onError
    );
  }

  /**
   * 画像の解放
   *
   * 配列に存在する画像全てを解放する。
   */
  public releaseTextures(): void {
    for (let i = 0; i < this._textures.getSize(); i++) {
      this._glManager.getGl().deleteTexture(this._textures.at(i).id);
      this._textures.set(i, null);
    }

    this._textures.clear();
  }

  /**
   * 画像の解放
   *
   * 指定したテクスチャの画像を解放する。
   * @param texture 解放するテクスチャ
   */
  public releaseTextureByTexture(texture: WebGLTexture): void {
    for (let i = 0; i < this._textures.getSize(); i++) {
      if (this._textures.at(i).id != texture) {
        continue;
      }

      this._glManager.getGl().deleteTexture(this._textures.at(i).id);
      this._textures.set(i, null);
      this._textures.remove(i);
      break;
    }
  }

  /**
   * 画像の解放
   *
   * 指定した名前の画像を解放する。
   * @param fileName 解放する画像ファイルパス名
   */
  public releaseTextureByFilePath(fileName: string): void {
    for (let i = 0; i < this._textures.getSize(); i++) {
      if (this._textures.at(i).fileName == fileName) {
        this._glManager.getGl().deleteTexture(this._textures.at(i).id);
        this._textures.set(i, null);
        this._textures.remove(i);
        break;
      }
    }
  }

  /**
   * setter
   * @param glManager
   */
  public setGlManager(glManager: LAppGlManager): void {
    this._glManager = glManager;
  }

  _textures: csmVector<TextureInfo>;
  private _glManager: LAppGlManager;
}

/**
 * 画像情報構造体
 */
export class TextureInfo {
  id: WebGLTexture = null; // テクスチャ
  width = 0; // 横幅
  height = 0; // 高さ
  usePremultply: boolean; // Premult処理を有効にするか
  fileName: string; // ファイル名
}
