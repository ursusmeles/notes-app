import type { Column, Database, Property, Value, View } from '../src/databaseModel';

export interface SharedView {
  name: string;
  type: View['type'];
  fields: { width: number; property: Property; mobileMin?: boolean }[];
  rows: Value[][];
  dateId?: string;
  checkboxId?: string;
  groupBy?: string;
}

export function usesPrivateFilter(view: View, properties: Property[]): boolean;
export function shareViewFields(view: View, properties: Property[]): {
  fields: Column[];
  dateId?: string;
  checkboxId?: string;
  groupBy?: string;
};
