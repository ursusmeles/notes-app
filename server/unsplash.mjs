import { RequestError } from './store.mjs';

const api = 'https://api.unsplash.com';
const photoId = /^[a-zA-Z0-9_-]{1,64}$/;

function urlAt(value, hostname) {
  if (typeof value !== 'string' || value.length > 2000) return null;
  const url = URL.parse(value);
  return url && ['https:', 'http:'].includes(url.protocol) && url.hostname === hostname &&
    !url.port && !url.username && !url.password ? url : null;
}

function attribution(value) {
  const url = urlAt(value, 'unsplash.com');
  if (!url) return null;
  url.protocol = 'https:';
  url.searchParams.set('utm_source', 'notes');
  url.searchParams.set('utm_medium', 'referral');
  return url.href;
}

async function unsplash(url) {
  const key = process.env.UNSPLASH_ACCESS_KEY?.trim();
  if (!key) throw new RequestError(503, 'Unsplash is not configured');
  const response = await fetch(url, {
    headers: { Authorization: 'Client-ID ' + key, 'Accept-Version': 'v1' },
    signal: AbortSignal.timeout(8000), redirect: 'error',
  }).catch(() => { throw new RequestError(502, 'Unsplash unavailable'); });
  if (response.status === 429 || (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0')) {
    throw new RequestError(429, 'Unsplash rate limit reached');
  }
  if (!response.ok) throw new RequestError(502, 'Unsplash unavailable');
  return response;
}

export async function searchPhotos(params) {
  const query = params.get('q')?.trim();
  const page = Number(params.get('page') ?? 1);
  if (!query || query.length > 100 || !Number.isInteger(page) || page < 1 || page > 100) {
    throw new RequestError(400, 'Invalid Unsplash search');
  }
  const url = new URL('/search/photos', api);
  url.search = new URLSearchParams({ query, page: String(page), per_page: '12', orientation: 'landscape', content_filter: 'high' });
  const data = await (await unsplash(url)).json();
  if (!Array.isArray(data.results)) throw new RequestError(502, 'Invalid Unsplash response');
  const photos = data.results.flatMap(photo => {
    if (!photo || typeof photo.id !== 'string' || !photoId.test(photo.id) || !photo.user?.name) return [];
    const image = urlAt(photo.urls?.regular, 'images.unsplash.com');
    const thumb = urlAt(photo.urls?.small, 'images.unsplash.com');
    const download = urlAt(photo.links?.download_location, 'api.unsplash.com');
    const authorUrl = attribution(photo.user.links?.html);
    if (!image || !thumb || !download || !authorUrl || download.pathname !== '/photos/' + photo.id + '/download' ||
        [image, thumb, download].some(url => url.protocol !== 'https:')) return [];
    return [{
      id: photo.id, image: image.href, thumb: thumb.href, download: download.href,
      author: photo.user.name, authorUrl, alt: photo.alt_description || '',
      color: /^#[a-f0-9]{6}$/i.test(photo.color) ? photo.color : undefined,
    }];
  });
  return { photos, hasMore: page < Math.min(Number(data.total_pages) || 0, 100) };
}

export async function trackCover(body) {
  const download = urlAt(body?.download, 'api.unsplash.com');
  if (!download || download.protocol !== 'https:' || !/^\/photos\/[a-zA-Z0-9_-]{1,64}\/download$/.test(download.pathname) ||
      download.searchParams.has('client_id') || download.hash) throw new RequestError(400, 'Invalid Unsplash selection');
  const response = await unsplash(download);
  await response.body?.cancel();
}
