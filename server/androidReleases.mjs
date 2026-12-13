import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const apkLimit = 64 * 1024 * 1024;
const versionNumber = /^[1-9]\d{0,9}$/;

export async function publishedAndroidRelease(directory, version) {
  if (version === undefined) {
    const entries = await readdir(directory, { withFileTypes: true }).catch(error => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    version = entries.reduce((latest, entry) => entry.isDirectory() && versionNumber.test(entry.name)
      ? Math.max(latest, Number(entry.name)) : latest, 0);
  }
  if (!version) return null;
  const release = join(directory, String(version));
  try {
    const metadata = JSON.parse(await readFile(join(release, 'release.json'), 'utf8'));
    return { metadata, apk: join(release, 'notes.apk') };
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export async function publishAndroidRelease(directory, versionCode, versionName, source) {
  if (!versionNumber.test(String(versionCode)) || versionCode > 2100000000 || !/^\d+\.\d+\.\d+$/.test(versionName)) {
    throw new Error('Invalid Android release version');
  }
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const draft = await mkdtemp(join(directory, '.upload-'));
  try {
    let bytes = 0;
    const hash = createHash('sha256');
    await pipeline(source, new Transform({ transform(chunk, _encoding, done) {
      bytes += chunk.length;
      if (bytes > apkLimit) return done(new Error('Android APK exceeds 64 MiB'));
      hash.update(chunk);
      done(null, chunk);
    } }), createWriteStream(join(draft, 'notes.apk'), { mode: 0o600 }));
    if (!bytes) throw new Error('Empty Android APK');
    const metadata = { versionCode, versionName, sha256: hash.digest('hex'), bytes };
    const latest = await publishedAndroidRelease(directory);
    if (latest && latest.metadata.versionCode > versionCode) throw new Error('A newer Android update is already published');
    await writeFile(join(draft, 'release.json'), JSON.stringify(metadata), { mode: 0o600 });
    try {
      await rename(draft, join(directory, String(versionCode)));
    } catch (error) {
      if (error.code !== 'ENOTEMPTY' && error.code !== 'EEXIST' && error.code !== 'EPERM') throw error;
      const current = await publishedAndroidRelease(directory, versionCode);
      if (!current) throw error;
      if (current.metadata.sha256 !== metadata.sha256 || current.metadata.versionName !== versionName) {
        throw new Error('A different APK already uses this Android version code');
      }
    }
    return metadata;
  } finally {
    await rm(draft, { recursive: true, force: true });
  }
}
