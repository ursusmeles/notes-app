import { $ctx } from '@milkdown/kit/utils';
import type { Connection } from './notebooks';

export type MediaContext = { notebookId: string; connection?: Connection };
export const mediaCtx = $ctx<() => MediaContext | undefined, 'notesMedia'>(() => undefined, 'notesMedia');
