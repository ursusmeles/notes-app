import { writeFile } from 'node:fs/promises';

const unicodeVersion = '18.0.0';
const cldrVersion = '49.0.0';
const unicodeUrl = `https://www.unicode.org/Public/${unicodeVersion}/emoji/emoji-test.txt`;
const cldrUrl = `https://raw.githubusercontent.com/unicode-org/cldr-json/${cldrVersion}/cldr-json`;

async function download(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
  return response;
}

async function annotations(locale) {
  const [base, derived] = await Promise.all([
    download(`${cldrUrl}/cldr-annotations-full/annotations/${locale}/annotations.json`).then((response) => response.json()),
    download(`${cldrUrl}/cldr-annotations-derived-full/annotationsDerived/${locale}/annotations.json`).then((response) => response.json()),
  ]);
  return new Map(
    Object.entries({ ...base.annotations.annotations, ...derived.annotationsDerived.annotations })
      .map(([symbol, entry]) => [symbol.replaceAll('\uFE0F', ''), entry]),
  );
}

const [unicode, polish, english] = await Promise.all([
  download(unicodeUrl).then((response) => response.text()),
  annotations('pl'),
  annotations('en'),
]);

const entries = [];
for (const line of unicode.split('\n')) {
  const match = /^([\dA-F ]+);\s+(?:fully-qualified|component)\s+# \S+ E[\d.]+ (.+)$/.exec(line);
  if (!match) continue;

  const [, codePoints, unicodeName] = match;
  const symbol = String.fromCodePoint(...codePoints.trim().split(/\s+/).map((hex) => parseInt(hex, 16)));
  const lookup = symbol.replaceAll('\uFE0F', '');
  const pl = polish.get(lookup);
  const en = english.get(lookup);
  const englishName = en?.tts?.[0] ?? unicodeName;
  const name = pl?.tts?.[0] ?? englishName;
  const keywords = [...new Set([...(pl?.default ?? []), ...(en?.default ?? [])])]
    .filter((keyword) => keyword !== name && keyword !== englishName).join(' ');
  entries.push([symbol, name, englishName, keywords]);
}

const expected = [...unicode.matchAll(/^# (?:fully-qualified|component) : (\d+)$/gm)]
  .reduce((count, match) => count + Number(match[1]), 0);
if (!expected || entries.length !== expected || new Set(entries.map(([symbol]) => symbol)).size !== expected) {
  throw new Error('Emoji catalog does not match the Unicode status counts');
}

const generated = [
  `// Generated from Unicode Emoji ${unicodeVersion} and CLDR ${cldrVersion}. See public/licenses/unicode.txt.`,
  '// Regenerate with node scripts/update-emoji-data.mjs.',
  '',
  'export const emojiData: readonly (readonly [symbol: string, name: string, englishName: string, keywords: string])[] = [',
  ...entries.map((entry) => `  ${JSON.stringify(entry)},`),
  '];',
  '',
].join('\n');
await writeFile(new URL('../src/emojiData.ts', import.meta.url), generated);
console.log(`Generated ${entries.length} emoji entries`);
