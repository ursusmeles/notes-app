import { t } from './language';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { cachePreview, getCachedPreview } from './notes';
import { webUrl } from './linkModel';

export { webUrl } from './linkModel';

type Metadata = { title: string; icon: string | null };
type PreviewResponse = { url: string; content: string };
const WebLinks = registerPlugin<{
  open(options: { url: string }): Promise<void>;
  preview(options: { url: string; icon: boolean }): Promise<PreviewResponse>;
}>('WebLinks');

const native = Capacitor.getPlatform() === 'android';
const metadataRequests = new Map<string, Promise<Metadata | null>>();
const iconData = /^data:image\/(?:png|jpeg|gif|webp|svg\+xml|x-icon|vnd\.microsoft\.icon|ico);base64,[A-Za-z0-9+/=]+$/;
// web.dev publishes its icon on gstatic and has no root favicon.
const webDevIcon = 'https://www.gstatic.com/devrel-devsite/prod/vb4b03099cc75a4c275280b885e0c433ed42d1b2bf24a1b5034f63b17a1c1c826/web/images/favicon.png';

export async function openWebLink(url: URL) {
  if (native) await WebLinks.open({ url: url.href });
  else window.open(url.href, '_blank', 'noopener,noreferrer');
}

async function previewPage(url: string): Promise<PreviewResponse> {
  if (native) return WebLinks.preview({ url, icon: false });
  const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(4500) });
  if (!response.ok) throw new Error(t("Nie udało się pobrać podglądu."));
  return { url: response.url, content: (await response.text()).slice(0, 256 * 1024) };
}

function browserIcon(address: URL) {
  if (address.protocol !== 'https:') return Promise.resolve(null);
  return new Promise<string | null>(resolve => {
    const image = new Image();
    const finish = (icon: string | null) => {
      clearTimeout(timer);
      image.onload = image.onerror = null;
      resolve(icon);
    };
    const timer = window.setTimeout(() => finish(null), 1500);
    image.referrerPolicy = 'no-referrer';
    image.onload = () => finish(address.href);
    image.onerror = () => finish(null);
    image.src = address.href;
  });
}

async function retrieveMetadata(url: URL): Promise<Metadata | null> {
  let saved: Metadata | null = null;
  try {
    const cached = await getCachedPreview(url.href);
    if (cached) saved = JSON.parse(cached) as Metadata;
  } catch { /* A missing cache does not block link editing. */ }
  if (!navigator.onLine || (saved && (native || saved.icon))) return saved;

  const page = await previewPage(url.href).catch(() => null);
  if (!page && native) return saved;
  const template = document.createElement('template');
  if (page) template.innerHTML = page.content;
  const title = (template.content.querySelector('title')?.textContent?.trim()
    || template.content.querySelector('meta[property="og:title"]')?.getAttribute('content')?.trim() || saved?.title || '')
    .replace(/\s+/g, ' ').slice(0, 240);
  const base = page ? webUrl(page.url) ?? url : url;
  const candidates = Array.from(template.content.querySelectorAll<HTMLLinkElement>('link[rel~="icon"][href], link[rel="apple-touch-icon"][href]'))
    .map((link) => link.getAttribute('href')!).slice(0, 5);
  if (base.hostname === 'web.dev') candidates.push(webDevIcon);
  candidates.push('/favicon.ico');
  if (!native) candidates.push('/favicon.svg', '/favicon.png', '/apple-touch-icon.png');
  let icon: string | null = null;
  for (const candidate of candidates) {
    try {
      const address = webUrl(new URL(candidate, base).href);
      if (!address) continue;
      if (!native) {
        // Rendering an image does not require the CORS permission needed to read its bytes.
        icon = await browserIcon(address);
        if (icon) break;
        continue;
      }
      const { content } = await WebLinks.preview({ url: address.href, icon: true });
      if (iconData.test(content)) {
        icon = content;
        break;
      }
    } catch { /* Try the next icon declared by the page. */ }
  }
  if (!title && !icon) return null;
  const result = { title, icon };
  await cachePreview(url.href, JSON.stringify(result)).catch(console.error);
  return result;
}

export function linkMetadata(url: URL) {
  // A local demo must not send pasted URLs or hostnames to preview services.
  if (import.meta.env.MODE === 'demo') return Promise.resolve(null);
  let request = metadataRequests.get(url.href);
  if (!request) {
    request = retrieveMetadata(url).finally(() => metadataRequests.delete(url.href));
    metadataRequests.set(url.href, request);
  }
  return request;
}
