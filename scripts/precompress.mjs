import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

const formats = {
  br: promisify(brotliCompress),
  gz: promisify(gzip)
};

// Compile both representations once. Keep the original for Range, older
// browsers, and hosts that do their own compression. No user data here.
export function precompressAssets() {
  return {
    name: 'tsukuyomi-precompress',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      async handler(_, bundle) {
        const jobs = [];
        for (const file of Object.values(bundle)) {
          if (!/^assets\/[\w.-]+-[\w-]{8,}\.(js|css)$/.test(file.fileName)) continue;
          const data = Buffer.from(file.type === 'chunk' ? file.code : file.source);
          if (data.length < 2048) continue;
          for (const [extension, encode] of Object.entries(formats)) {
            const options = extension === 'br' ? { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } } : { level: 9 };
            jobs.push(encode(data, options).then(source => {
              // Match the Linux builder's RFC 1952 OS byte on macOS too.
              if (extension === 'gz') source[9] = 3;
              if (source.length < data.length) this.emitFile({ type: 'asset', fileName: file.fileName + '.' + extension, source });
            }));
          }
        }
        await Promise.all(jobs);
      }
    }
  };
}
