import type { Column, Database, Property, Row, Value, Values, View } from '../src/databaseModel';
import type { Note } from '../src/noteModel';
import type { Attachment } from './attachments.mjs';

export type RelationSources = Map<string, { note: Note; config: Database; entries: Map<string, Note>; rows: Map<string, Row> }>;
export function indexRelations(notes: Note[]): RelationSources;
export function compareNotes(first: Note, second: Note): number;
export const columnSizes: { readonly xs: 64; readonly s: 112; readonly m: 160; readonly l: 224; readonly xl: 320 };
export function readDatabaseData(note: Note): { config?: Database; values?: Values; fields?: Property[]; template?: true; files?: Attachment[] };
export function readCell(row: Row, property: Property): Value;
export function supportsColumnSummary(property: Property): boolean;
export function sumColumn(rows: Row[], property: Property): number | null;
export function rowWithFormulas(note: Note, properties: Property[], sources?: RelationSources): Row;
export function databaseProperties(config: Database): Property[];
export function listCheckbox(view: View, properties: Property[]): Property | undefined;
export function calendarDate(view: Pick<View, 'dateId'>, properties: Property[]): Property | undefined;
export function viewColumns(view: View, properties: Property[]): Column[];
export function viewRows(notes: Note[], properties: Property[], view: View, sources?: RelationSources): Row[];
