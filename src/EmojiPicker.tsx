import { currentLanguage, t } from './language';
import { Search } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { emojiData } from './emojiData';
import { Button } from './ui';

const batchSize = 80;
type Emoji = (typeof emojiData)[number];

function fold(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ł', 'l')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

function indexEmoji(entry: Emoji) {
  const [, name, englishName, keywords] = entry;
  const names = [fold(name), fold(englishName)];
  return { entry, names, index: ` ${names.join(' ')} ${fold(keywords)}` };
}

// Opening the grid only needs glyphs and labels. Normalize search metadata
// incrementally while idle, or finish synchronously on the first query.
const indexedEmojis: ReturnType<typeof indexEmoji>[] = [];
function indexBatch(deadline?: IdleDeadline) {
  while (indexedEmojis.length < emojiData.length) {
    indexedEmojis.push(indexEmoji(emojiData[indexedEmojis.length]!));
    if (deadline && deadline.timeRemaining() < 2) {
      requestIdleCallback(indexBatch);
      return;
    }
  }
}
if (typeof requestIdleCallback === 'function') requestIdleCallback(indexBatch);

function searchEmojis(query: string) {
  const text = query.trim();
  if (!text) return emojiData;
  const glyph = text.replaceAll('\uFE0F', '');
  const exactEmoji = emojiData.find(([symbol]) => symbol.replaceAll('\uFE0F', '') === glyph);
  if (exactEmoji) return [exactEmoji];

  const normalized = fold(text);
  if (!normalized) return [];
  indexBatch();
  const terms = normalized.split(' ');
  const exact: Emoji[] = [];
  const matchesByName: Emoji[] = [];
  const matchesByKeyword: Emoji[] = [];
  for (const { entry, names, index } of indexedEmojis) {
    if (!terms.every((term) => index.includes(` ${term}`))) continue;
    if (names.includes(normalized)) exact.push(entry);
    else if (names.some((name) => name.startsWith(normalized))) matchesByName.push(entry);
    else matchesByKeyword.push(entry);
  }
  return [...exact, ...matchesByName, ...matchesByKeyword];
}

export default function EmojiPicker({ value, onSelect }: {
  value: string | null;
  onSelect: (value: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(batchSize);
  const grid = useRef<HTMLDivElement>(null);
  const matches = useMemo(() => searchEmojis(query), [query]);
  const polish = currentLanguage() === 'pl';
  const selected = value?.startsWith('emoji:') ? value.slice(6).replaceAll('\uFE0F', '') : null;
  const hasMore = limit < matches.length;

  function showMore() { setLimit((current) => Math.min(current + batchSize, matches.length)); }

  return (
    <>
      <label className="emoji-search">
        <Search size={16} aria-hidden="true" />
        <input type="search" aria-label={t("Szukaj emoji")} placeholder={t("Szukaj emoji")} value={query}
          autoComplete="off" spellCheck={false} onChange={(event) => {
            setQuery(event.target.value);
            setLimit(batchSize);
            if (grid.current) grid.current.scrollTop = 0;
          }} />
      </label>
      <div className="icon-grid emoji-grid" ref={grid} onScroll={(event) => {
        const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
        if (hasMore && scrollHeight - scrollTop - clientHeight < clientHeight / 2) showMore();
      }}>
        {matches.slice(0, limit).map(([symbol, pl, en]) => (
          <Button className="icon-button" key={symbol} aria-label={polish ? pl : en} title={polish ? pl : en}
            aria-pressed={selected === symbol.replaceAll('\uFE0F', '')} onClick={() => onSelect(`emoji:${symbol}`)}>
            <span className="page-emoji" aria-hidden="true">{symbol}</span>
          </Button>
        ))}
        {hasMore ? <Button className="emoji-more" onClick={showMore}>{t("Pokaż więcej")}</Button> : null}
        {!matches.length ? <p className="emoji-status" role="status">{t("Brak pasujących emoji.")}</p> : null}
      </div>
    </>
  );
}
