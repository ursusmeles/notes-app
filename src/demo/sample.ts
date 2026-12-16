import type { Note } from '../noteModel';
import type { Property, View } from '../databaseModel';
import { localDateKey, dailyId } from '../dailyModel';
import { attachmentBase64 } from '../attachments';
import { makeNotebookArchive } from '../../shared/notebookArchive.mjs';

const repository = 'https://github.com/ursusmeles/notes-app';
export const demoLinks = {
  apk: repository + '/releases/latest/download/Notes.apk',
  sync: repository + '/blob/main/docs/self-hosting.md',
  repository,
};

export const originalGuide = [
  'Edit anything here. Your copy stays in this browser. To keep a file or start over, open **Demo · Saved locally** at the bottom of the sidebar.',
  '## Writing', 'Type `/` for blocks or `[[` to link a note. Try editing the [Block showcase](notes://note/blocks "notes:auto"). This checklist also appears in **All tasks**.',
  '- [ ] Pick a photo for the wall\n- [ ] Add a note about the paper',
  '## Moving things around', 'Open the [Trail atlas](notes://note/atlas) in **Board** and drag a card to another column. Switch to **Calendar** to change the date.',
  '### Keyboard', '**Ctrl+K** to search · **Ctrl+Shift+P** for commands\n\nPress **Ctrl+A** once for the current block and twice for the whole note body.',
].join('\n\n');

export const gettingStarted = [
  originalGuide,
  '## Keep your notebook',
  'Choose **Demo · Saved locally → Export notebook**. In Notes on Android or your own server, open **Notebooks → Import** and select the exported file.',
  '[Android APK](' + demoLinks.apk + ') · [Self-hosted sync](' + demoLinks.sync + ') · [GitHub](' + demoLinks.repository + ')',
].join('\n\n');

const stage: Property = { id: 'stage', name: 'Stage', type: 'status', options: [
  { id: 'plan', label: 'Planned', color: 'blue' },
  { id: 'field', label: 'In the field', color: 'orange' },
  { id: 'done', label: 'Done', color: 'green' },
] };
const fields: Property[] = [
  stage, { id: 'date', type: 'date', dateFormat: 'short', name: 'Visit' },
  { id: 'end', type: 'date', dateFormat: 'short', name: 'Return' },
  { id: 'done', type: 'checkbox', name: 'Printed' },
  { id: 'progress', type: 'progress', name: 'Progress', display: 'bar' },
];
const gear: Property[] = [
  { id: 'weight', type: 'number', name: 'Grams' }, { id: 'done', type: 'checkbox', name: 'Packed' },
  { id: 'routes', type: 'relation', name: 'Trails', databaseId: 'atlas' },
  { id: 'count', type: 'rollup', name: 'Uses', relationId: 'routes', aggregate: 'count' },
];

function view(type: View['type'], show: string[], properties = fields): View {
  return {
    id: type, type, name: type[0]!.toUpperCase() + type.slice(1),
    groupBy: type === 'board' ? 'stage' : undefined,
    dateId: properties === fields ? 'date' : undefined,
    endDateId: type === 'timeline' ? 'end' : undefined,
    checkboxId: type === 'list' ? 'done' : undefined,
    columns: ['icon', 'title', ...properties.map(p => p.id)].map(id => ({
      id, width: id === 'title' ? 220 : 116, auto: true, hidden: id !== 'title' && !show.includes(id),
    })),
    filters: [], sorts: [], filterJoin: 'all',
  };
}

function linked(source: string, layout: View) {
  return '::notesDatabase{source="' + source + '" layout="' + encodeURIComponent(JSON.stringify(layout)) + '"}';
}

function shortcuts(...links: [string, string][]) {
  return links.map(([id, title]) => `[${title}](notes://note/${id} "notes:auto")`).join('\u2003');
}

const trails = [
  ['forest', 'Roztoka Valley', 'plan', 15, 3, 'Go back to the bend just past the wooden bridge. Last time I was on the wrong side of the stream.'],
  ['lake', 'Lakeside shelter', 'done', 100, -3, 'Anka picked the one with the kitchen light on. She can tell who was on the early shift from the way the blind is rolled up.'],
  ['peaks', 'Red Peaks', 'field', 65, 0, 'That red speck on the ridge in frame 22 is a walker. I nearly cleaned it up thinking it was dust.'],
  ['twilight', 'Black Lake', 'field', 50, 1, 'The far bank’s gone black on the proof. Try the lighter scan.'],
  ['valley', 'Alpine meadows', 'done', 100, -5, 'Printed on the last sheet of cotton rag. Looks good even with the yellow bulbs in the dining room.'],
  ['ponds', 'Five Lakes Valley', 'plan', 25, 5, 'Kuba has a phone shot from the little bridge where you can see three roofs in a row. Ask him for the pin.'],
] as const;

async function picture(id: string) {
  const url = new URL(`../assets/covers/${id}.webp`, import.meta.url);
  const response = await fetch(url);
  if (!response.ok) throw new Error('Sample image unavailable');
  return 'data:image/webp;base64,' + await attachmentBase64(await response.blob());
}

export async function sampleNotes() {
  const images = new Map(await Promise.all(['tatras', ...trails.map(t => t[0])].map(async id =>
    [id, await picture(id)] as const)));
  const now = new Date();
  function day(offset: number) {
    return localDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset));
  }
  const notes: Note[] = [];
  function add(id: string, title: string, icon: string, markdown: string,
    options: { cover?: string; parent?: string; data?: object } = {}) {
    const { cover, parent, data } = options;
    notes.push({
      id, title, icon: 'icon:' + icon, markdown, font: 'sans', parentId: parent ?? null,
      updatedAt: now.valueOf() - notes.length * 3600000, position: notes.length, archivedAt: null,
      databaseData: data && JSON.stringify(data),
      coverData: cover && JSON.stringify({ kind: 'upload', image: images.get(cover), illustration: cover, x: 50, y: 50 }),
    });
  }

  const prints = linked('atlas', { ...view('list', ['stage']), name: 'Still to print',
    filters: [{ id: 'todo', property: 'done', op: 'eq', value: false }] });
  const packing = linked('gear', { ...view('list', ['weight'], gear), name: 'Camera bag' });
  add('light', 'Light in the Tatras', 'mountain', [
    shortcuts(['studio', 'Field notes'], ['journal', 'Photography journal'], ['prints', 'Print tests'], ['reading', 'Reading list']),
    '::::columns\n:::column\n' + prints + '\n:::\n\n:::column\n' + packing + '\n:::\n::::',
    linked('atlas', { ...view('gallery', []), name: 'Six for the wall' }),
    shortcuts(['start', 'Getting started'], ['blocks', 'Block showcase']),
  ].join('\n\n'), { cover: 'tatras' });

  add('atlas', 'Trail atlas', 'map', '', { data: { config: { enabled: true, properties: fields, views: [
    view('gallery', ['stage', 'date']), view('board', ['date', 'progress']), view('list', ['stage']),
    view('table', ['stage', 'date', 'progress', 'done']), view('calendar', ['stage']), view('timeline', ['stage']),
  ] } } });
  for (const [id, name, stage, progress, offset, text] of trails) {
    add(id, name, 'camera', text, { parent: 'atlas', cover: id, data: { values: {
      stage, progress, date: day(offset), end: day(offset + 1), done: stage === 'done',
    } } });
  }

  const gallery = ['forest', 'lake', 'peaks'].map(id =>
    '![' + trails.find(t => t[0] === id)![1] + '](' + images.get(id) + ')').join('\n\n');
  add('journal', 'Photography journal', 'book', [
    '## Roll 7', 'Frames 9, 14 and 22. I had the lake first for ages. It makes more sense in the middle.',
    ':::gallery\n' + gallery + '\n:::',
    '### Last couple of days', '[By the lake](notes://note/' + dailyId(day(-1)) + ') · [Frame 37](notes://note/' + dailyId(day(-2)) + ')',
  ].join('\n\n'));
  add(dailyId(day(-1)), 'By the lake', 'aperture', 'Sat on the jetty for half an hour waiting for a duck to get out of the shot. Just looked at the contact sheet. I like the one with the duck.\n\n- [ ] Make a small copy for Kuba');
  add(dailyId(day(-2)), 'Frame 37', 'sun', 'There’s half a frame left at the end of roll 7. The lab skipped it, but I can see Kuba laughing through the magnifier.\n\n- [ ] Scan the end of the strip by hand');

  add('gear', 'Camera gear', 'camera', '', { data: { config: { enabled: true, properties: gear, views: [
    view('table', ['done', 'weight', 'routes', 'count'], gear), view('list', ['weight'], gear),
  ] } } });
  const pack = [
    ['body', 'Camera body', 485, true, ['lake', 'peaks', 'forest'], 'Spare batteries in the little zip pocket under the lid.'],
    ['prime', '35 mm lens', 275, true, ['forest', 'lake'], 'The focus ring gets stiff in the cold. Ask about it when I pick up the negatives.'],
    ['tripod', 'Travel tripod', 820, false, ['twilight', 'peaks'], 'Quick-release plate is still on Kuba’s camera.'],
    ['filter', 'Polarising filter', 34, false, ['lake'], '52 mm. Found the case, still looking for the filter.'],
  ] as const;
  for (const [id, title, weight, done, routes, text] of pack) {
    add(id, title, 'aperture', text, { parent: 'gear', data: { values: { weight, done, routes } } });
  }
  add('studio', 'Field notes', 'pen', [
    '## Roll 7 · ISO 400', '| Frame | Aperture | Shutter |\n| --- | --- | --- |\n| 09 · Forest | f/4 | 1/125 s |\n| 14 · Lake | f/8 | 1/30 s |\n| 22 · Ridge | f/11 | 1/60 s |',
    '::::columns\n:::column\n### Colour\n\nThe scan of 14 is very green. The white curtains in the kitchen window should help with the colour balance.\n:::\n\n:::column\n### Black and white\n\nTried 22 in black and white. You can barely see the walker. Keep the red jacket.\n:::\n::::',
    '### Renaming the scans', 'Pad the numbers or frame 10 ends up between 1 and 2 again.',
    '~~~js\nconst filename = (place, frame) =>\n  place + "-" + String(frame).padStart(3, "0") + ".tif"\n~~~',
  ].join('\n\n'));
  add('prints', 'Print tests', 'palette', [
    'The pearl paper looked fine in the shop. Under glass I can see the whole dining room in it, including myself.',
    'Matte for all six. Leave 12 mm for the frame.',
    '- [x] Write the paper names on the backs in pencil\n- [ ] Get a price for six A3s on the same paper as [Alpine meadows](notes://note/valley)',
  ].join('\n\n'), { parent: 'studio' });
  add('reading', 'Reading list', 'bookmark', [
    '## On the train',
    '- **The Living Mountain**, Nan Shepherd. Pick up where I left off on the train down.\n- **Ways of Seeing**, John Berger. Give this back to Anka.\n- **On Photography**, Susan Sontag. Renew online.',
    '## Old photographs', 'Look for dining rooms in the early mountain huts. Did they hang pictures above the tables?',
    '[The Met collection](https://www.metmuseum.org/art/collection "notes:bookmark-label")',
    '[Library of Congress photographs](https://www.loc.gov/pictures/ "notes:bookmark-label")',
  ].join('\n\n'));
  add('start', 'Getting started', 'compass', gettingStarted);
  add('blocks', 'Block showcase', 'notebook', [
    'Anka taped six sheets of A4 above the long table at the hut and sent me a photo. They look tiny up there. I’ll take an A3 print up tomorrow.',
    '## Morning bus',
    '- [x] Borrow a tube from the print shop\n- [ ] Pack the print and a tape measure\n- [ ] Meet Kuba @' + day(1) + ' 05:15',
    '## Six for the wall',
    'The shortlist’s in the [Trail atlas](notes://note/atlas). Put [Black Lake](notes://note/twilight) furthest from the window. Too much glare on that one.',
    prints,
    ':::toggle{collapsed=true}\n### If it rains\n\nAsk Anka for the key to the drying room. I still want a picture of all those boots under the window.\n:::',
    '> [!CALLOUT blue]\n>\n> Leave 12 mm around each print. The frame cut off the tops of the trees on the first two [print tests](notes://note/prints).',
  ].join('\n\n'));
  return makeNotebookArchive('Light in the Tatras', notes).notes;
}
