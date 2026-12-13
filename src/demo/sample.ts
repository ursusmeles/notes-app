import type { Note } from '../noteModel';
import type { Property, View } from '../databaseModel';
import { localDateKey, dailyId } from '../dailyModel';
import { attachmentBase64 } from '../attachments';
import { makeNotebookArchive } from '../../shared/notebookArchive.mjs';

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

const trails = [
  ['peaks', 'Red Peaks', 'field', 65, 0, 'Wait for the last band of light on the ridge. Keep the dark slope in the foreground.'],
  ['lake', 'Lakeside shelter', 'done', 100, -3, 'The water held still just long enough for one frame. Print the version with a single ripple.'],
  ['forest', 'Roztoka Valley', 'plan', 15, 3, 'Look for a gap in the spruces where the sun catches the mist. Take the short lens.'],
  ['twilight', 'Black Lake', 'field', 50, 1, 'Return at blue hour. Try a slower exposure to soften the reflection of the far bank.'],
  ['valley', 'Alpine meadows', 'done', 100, -5, 'The grasses went copper half an hour before sunset. The small print works better on cotton paper.'],
  ['ponds', 'Five Lakes Valley', 'plan', 25, 5, 'Leave the sky out of the first frame. Make a second one from the bridge and compare the two.'],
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

  const shots: View = { ...view('list', ['stage']), name: 'Still to print',
    filters: [{ id: 'todo', property: 'done', op: 'eq', value: false }] };
  add('light', 'Light in the Tatras', 'mountain', [
    'We have a few minutes between the first light on the ridge and the sun reaching the valley floor. One camera, one lens. Leave some room for the sky.',
    '## Before sunrise',
    '- [x] Check the weather at the shelter\n- [ ] Pack the tripod and a spare battery\n- [ ] Meet by the lake @' + day(1) + ' 05:15',
    '## The first six prints',
    'Start with the [Trail atlas](notes://note/atlas). The quiet frame from [Black Lake](notes://note/twilight) might work better opposite the forest than next to another reflection.',
    '::notesDatabase{source="atlas" layout="' + encodeURIComponent(JSON.stringify(shots)) + '"}',
    ':::toggle{collapsed=true}\n### If the clouds come in\n\nFollow the stream into the forest. Wet bark and lichen look best in diffuse light.\n:::',
    '> [!CALLOUT blue]\n>\n> For the final spread, pair a wide landscape with a detail from the same spot. See the [print tests](notes://note/prints).',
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
    '## Three kinds of light', 'Mist in the trees, still water, the last strip of sun on the peaks. The same roll of film, twelve hours apart.',
    ':::gallery\n' + gallery + '\n:::',
    '### From the trail', '[By the lake](notes://note/' + dailyId(day(-1)) + ') · [A roll of film](notes://note/' + dailyId(day(-2)) + ')',
  ].join('\n\n'));
  add(dailyId(day(-1)), 'By the lake', 'aperture', 'At six the lake was the colour of the sky. A duck crossed the frame and left a perfect V.\n\n- [ ] Send a print to the shelter');
  add(dailyId(day(-2)), 'A roll of film', 'sun', 'The last frame on the roll was a mistake. I pressed the shutter while lowering the camera. All grass, in motion. Keep it.');

  const gear: Property[] = [
    { id: 'weight', type: 'number', name: 'Grams' }, { id: 'done', type: 'checkbox', name: 'Packed' },
    { id: 'routes', type: 'relation', name: 'Trails', databaseId: 'atlas' },
    { id: 'count', type: 'rollup', name: 'Uses', relationId: 'routes', aggregate: 'count' },
  ];
  add('gear', 'Camera gear', 'camera', '', { data: { config: { enabled: true, properties: gear, views: [
    view('table', ['done', 'weight', 'routes', 'count'], gear), view('list', ['weight'], gear),
  ] } } });
  const pack = [
    ['body', 'Camera body', 485, true, ['lake', 'peaks', 'forest']],
    ['prime', '35 mm lens', 275, true, ['forest', 'lake']],
    ['tripod', 'Travel tripod', 820, false, ['twilight', 'peaks']],
    ['filter', 'Polarising filter', 34, false, ['lake']],
  ] as const;
  for (const [id, title, weight, done, routes] of pack) {
    add(id, title, 'aperture', '', { parent: 'gear', data: { values: { weight, done, routes } } });
  }
  add('studio', 'Field notes', 'pen', [
    '## Exposure log', '| Frame | Aperture | Shutter |\n| --- | --- | --- |\n| Lake | f/8 | 1/30 s |\n| Forest | f/4 | 1/125 s |\n| Ridge | f/11 | 1/60 s |',
    '::::columns\n:::column\n### Colour\n\nWarm highlights on the ridge. Keep the snow neutral.\n:::\n\n:::column\n### Monochrome\n\nSilver trunks in the mist. Let the shadows fall to black.\n:::\n::::',
    '### File names', '~~~js\nconst filename = (place, frame) =>\n  place + "-" + String(frame).padStart(3, "0") + ".tif"\n~~~',
  ].join('\n\n'));
  add('prints', 'Print tests', 'palette', 'Try the same image on matte and pearl. Compare them in daylight.\n\n- [ ] Order a sample pack\n- [x] Mark the back of each proof in pencil', { parent: 'studio' });
  add('reading', 'Reading list', 'bookmark', '## On the train\n\n- **Ways of Seeing** — John Berger. Revisit the essay on reproduction.\n- **The Living Mountain** — Nan Shepherd. Read the chapter on water by the lake.\n- **On Photography** — Susan Sontag. Bring a pencil.\n\n## Reference\n\n[The Met collection](https://www.metmuseum.org/art/collection "notes:bookmark-label")\n\n[Library of Congress photographs](https://www.loc.gov/pictures/ "notes:bookmark-label")');
  add('start', 'Getting started', 'compass', [
    'This is your own editable copy. Changes stay in this browser. You can export your notebook or start over from **Demo** at the bottom of the sidebar.',
    '## Try it here', '- [ ] Check this box and find it in **All tasks**\n- [ ] Type `/` on an empty line to add a block\n- [ ] Type `[[` to link a note',
    'Open the [Trail atlas](notes://note/atlas), switch to **Board** and drag a card to another column. Open **Calendar** to move a visit to a different day.',
    '### Shortcuts', '**Ctrl+K** searches this notebook. **Ctrl+Shift+P** opens the command palette. **Ctrl+A** selects a block, then the whole note body.',
  ].join('\n\n'));
  return makeNotebookArchive('Light in the Tatras', notes).notes;
}
