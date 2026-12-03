// Writes a Brotli (".br") and a gzip (".gz") copy beside each given file, so that a release server
// sends the copy that a browser accepts without compressing each response. Usage:
// `bun compressAssets.ts <file>...`

import fs from "node:fs";
import zlib from "node:zlib";

const files = process.argv.slice(2);
if (files.length === 0) {
  throw new Error("Usage: bun compressAssets.ts <file>...");
}
for (const file of files) {
  const contents = fs.readFileSync(file);
  fs.writeFileSync(
    `${file}.br`,
    zlib.brotliCompressSync(contents, {
      params: {
        [zlib.constants.BROTLI_PARAM_QUALITY]:
          zlib.constants.BROTLI_MAX_QUALITY,
        [zlib.constants.BROTLI_PARAM_SIZE_HINT]: contents.length,
      },
    }),
  );
  fs.writeFileSync(
    `${file}.gz`,
    zlib.gzipSync(contents, { level: zlib.constants.Z_BEST_COMPRESSION }),
  );
}
