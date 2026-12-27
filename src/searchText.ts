export function cleanText(text: string) {
  return text.replace(/\s+/gu, ' ').trim().normalize('NFC');
}

const unaccented: Record<string, string> = { ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z', İ: 'i' };

export function foldSearchText(text: string) {
  // Polish letters fold one to one so match offsets also work in the displayed text.
  return text.replace(/İ/g, 'i').toLowerCase().replace(/[ąćęłńóśźż]/g, letter => unaccented[letter]!);
}

export function searchQuery(text: string) {
  return foldSearchText(cleanText(text));
}

export function matchRanges(text: string, query: string) {
  if (!query) return [];
  const folded = foldSearchText(text);
  const ranges: { start: number; end: number }[] = [];
  for (let start = folded.indexOf(query); start >= 0; start = folded.indexOf(query, start + query.length)) {
    ranges.push({ start, end: start + query.length });
  }
  return ranges;
}
