import type { Heading } from './searchCache';
import { searchQuery } from './searchText';

export const pageLinkId = (address: string) => /^notes:\/\/note\/([a-z0-9-]{1,128})(?:#[^\s]*)?$/i.exec(address)?.[1];
export function hrefFor(id: string, anchor?: string) {
  return /^[a-z0-9-]{1,128}$/i.test(id) ? 'notes://note/' + id + (anchor ? '#' + anchor : '') : '';
}
export function headingAnchor(heading: Heading, index: number) {
  return index + '-' + encodeURIComponent(searchQuery(heading.title).slice(0, 180).replace(/[\uD800-\uDBFF]$/, ''))
    .replace(/\(/g,'%28').replace(/\)/g,'%29');
}
export function headingTarget<T extends Heading>(headings: T[], anchor: string) {
  const match = /^(\d+)-(.*)$/.exec(anchor);
  if (!match) return;
  const position = Number(match[1]);
  const same = headings[position];
  // Prefer a title match after reordering. The original slot also survives a rename.
  if (same && headingAnchor(same, position) === anchor) return same;
  return headings.find(h => headingAnchor(h, position) === anchor) ?? same;
}
export type NoteMatch = { id: string; query?: string; anchor?: string; task?: number; link?: string };
