export const richLinkTitle = 'notes:rich-link';
export const namedRichLinkTitle = 'notes:rich-link-label';
export const linkIconTitle = 'notes:link-icon';

export function webUrl(value: string) {
  try {
    const url = new URL(value);
    if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password) return url;
  } catch { /* An incomplete address cannot be opened. */ }
  return null;
}

export function bareWebUrl(text: string) {
  if (!/^(?:https?:\/\/|www\.)[^\s<>]+$/i.test(text)) return null;
  const startsWithWww = /^www\./i.test(text);
  const url = webUrl(startsWithWww ? `https://${text}` : text);
  if (startsWithWww && url) {
    const labels = url.hostname.replace(/\.$/, '').split('.');
    if (labels.length < 3 || !labels.every((label) => /^[\da-z](?:[\da-z-]{0,61}[\da-z])?$/i.test(label))) return null;
  }
  return url;
}

export function richLinkMarkdown(url: URL) {
  const label = url.href.replace(/[\\[\]]/g, '\\$&');
  return `[${label}](<${url.href}> "${richLinkTitle}")`;
}
