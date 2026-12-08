/**
 * 公的データの元ファイルを data-raw/ にダウンロードする。
 * 既にあるファイルは飛ばす(--force で取り直す)。境界データの zip は展開する。
 */
import { execFile } from 'node:child_process';
import { constants } from 'node:crypto';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { get } from 'node:https';
import { dirname } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { RAW_SOURCES } from './sources.ts';

const rawDir = fileURLToPath(new URL('../data-raw/', import.meta.url));
const MAX_REDIRECTS = 5;
const force = process.argv.includes('--force');

/**
 * fetch() ではなく node:https を使う。国土地理院のサーバーが旧式の TLS 再ネゴシエーションを
 * 要求し、Node の既定設定(fetch)では接続が拒否されるため。
 */
function request(url: string, redirectsLeft = MAX_REDIRECTS): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    get(url, { secureOptions: constants.SSL_OP_LEGACY_SERVER_CONNECT }, (response) => {
      const status = response.statusCode ?? 0;
      const location = response.headers.location;
      if (status >= 300 && status < 400 && location) {
        response.resume();
        if (redirectsLeft === 0) {
          reject(new Error(`Too many redirects: ${url}`));
          return;
        }
        resolve(request(new URL(location, url).toString(), redirectsLeft - 1));
        return;
      }
      if (status !== 200) {
        response.resume();
        reject(new Error(`Download failed (${status}): ${url}`));
        return;
      }
      resolve(response);
    }).on('error', reject);
  });
}

for (const source of RAW_SOURCES) {
  const destination = rawDir + source.fileName;
  if (existsSync(destination) && !force) {
    console.log(`skip ${source.fileName} (already downloaded)`);
  } else {
    await mkdir(dirname(destination), { recursive: true });
    console.log(`downloading ${source.url}`);
    await pipeline(await request(source.url), createWriteStream(destination));
  }
  // 展開済みのファイルが欠けていれば(設定を変えた後など)、ダウンロード済みの zip から展開し直す
  const extract = source.extract ?? [];
  if (extract.some((member) => !existsSync(`${dirname(destination)}/${member}`))) {
    await promisify(execFile)('unzip', ['-o', '-q', destination, ...extract, '-d', dirname(destination)]);
    console.log(`extracted ${source.fileName}`);
  }
}
