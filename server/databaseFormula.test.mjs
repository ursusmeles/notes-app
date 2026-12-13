import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateFormula } from '../shared/databaseFormula.mjs';
import { rowWithFormulas, sumColumn, viewRows } from '../shared/databaseRows.mjs';
import { makeNotebookArchive, readNotebookArchive } from '../shared/notebookArchive.mjs';

test('database formulas combine typed numbers with numeric fields', () => {
  const field = { field: 'price' };
  const read = id => ({ price: 12, amount: 4, missing: undefined, text: '12' })[id];
  assert.equal(calculateFormula({ operator: '+', left: 3, right: field }, read), 15);
  assert.equal(calculateFormula({ operator: '-', left: field, right: 3 }, read), 9);
  assert.equal(calculateFormula({ operator: '*', left: field, right: { field: 'amount' } }, read), 48);
  assert.equal(calculateFormula({ operator: '/', left: field, right: 4 }, read), 3);
  assert.equal(calculateFormula({ operator: '*', left: 0, right: field }, read), 0);
  assert.equal(calculateFormula({ operator: '/', left: field, right: 0 }, read), null);
  assert.equal(calculateFormula({ operator: '+', left: { field: 'missing' }, right: 3 }, read), null);
  assert.equal(calculateFormula({ operator: '+', left: { field: 'text' }, right: 3 }, read), null);
  assert.equal(calculateFormula({ operator: '%', left: 12, right: 5 }, read), null);
  assert.equal(calculateFormula({ operator: '*', left: Number.MAX_VALUE, right: 2 }, read), null);
});

test('notebook archives preserve formula definitions and reject malformed operands', () => {
  const formula = { operator: '/', left: { field: 'price' }, right: 2, roundUp: true, decimalPlaces: 2 };
  const config = { enabled: true, properties: [{ id: 'price', name: 'Cena', type: 'number' },
    { id: 'half', name: 'Połowa', type: 'number', formula }],
    views: [{ id: 'table', name: 'Tabela', type: 'table', filterJoin: 'all',
      columns: [{ id: 'price', hidden: false, width: 112, auto: true, summary: false }], sorts: [], filters: [] }] };
  const note = { id: 'database', title: 'Baza', markdown: '', icon: null, archivedAt: null, updatedAt: 1,
    font: 'sans', parentId: null, position: 0, databaseData: JSON.stringify({ config }) };
  const archive = makeNotebookArchive('Formuły', [note]);
  assert.deepEqual(readNotebookArchive(JSON.parse(JSON.stringify(archive))).notes, [note]);
  formula.right = 'wrong';
  assert.throws(() => makeNotebookArchive('Formuły', [{ ...note, databaseData: JSON.stringify({ config }) }]), /Invalid note/);
});

test('round-up formulas use the next integer and preserve null results', () => {
  const formula = { operator: '/', left: { field: 'price' }, right: 2, roundUp: true };
  assert.equal(calculateFormula(formula, () => 5), 3);
  assert.equal(calculateFormula(formula, () => -5), -2);
  assert.equal(calculateFormula(formula, () => -1), 0);
  assert.equal(calculateFormula(formula, () => 6), 3);
  assert.equal(calculateFormula(formula, () => null), null);
  assert.equal(calculateFormula({ ...formula, right: 0 }, () => 5), null);
  assert.equal(calculateFormula({ ...formula, roundUp: false }, () => 5), 2.5);
  assert.equal(calculateFormula({ ...formula, roundUp: 'yes' }, () => 5), null);
});

test('round-up precision uses decimal operands at currency boundaries', () => {
  const rounded = (operator, left, right, decimalPlaces = 2) =>
    calculateFormula({ operator, left, right, roundUp: true, decimalPlaces }, () => null);
  assert.equal(rounded('+', 0.1, 0.2), 0.3);
  assert.equal(rounded('*', 0.07, 3), 0.21);
  assert.equal(rounded('-', 2.1, 0.4), 1.7);
  assert.equal(rounded('/', 1, 8), 0.13);
  assert.equal(rounded('/', 1, -8), -0.12);
  assert.equal(rounded('/', -1, -8), 0.13);
  assert.equal(rounded('/', 1, 0), null);
  assert.equal(rounded('*', 1e-8, 2), 0.01);
  assert.equal(rounded('/', 1, 3, 5), 0.33334);
  assert.equal(rounded('+', 1, 2, 21), null);
  assert.equal(rounded('+', 1, 2, -1), null);
  assert.equal(rounded('+', 1, 2, 1.5), null);
});

test('column totals use filtered rows and calculated values', () => {
  const price = { id: 'price', type: 'currency', name: 'Price' };
  const half = { id: 'half', type: 'formula', name: 'Half',
    formula: { operator: '/', left: { field: 'price' }, right: 0.1, roundUp: true } };
  const notes = [0.1, 0.2, 0.9, null, '12'].map((value, position) => ({
    id: 'note-' + position, position, updatedAt: 1, databaseData: JSON.stringify({ values: { price: value } }),
  }));
  const view = { columns: [], sorts: [], filterJoin: 'all', filters: [{ property: 'price', op: 'lt', value: 0.5 }] };
  const rows = viewRows(notes, [price, half], view);
  assert.equal(sumColumn(rows, price), 0.3);
  assert.equal(sumColumn(rows, half), 3);
  assert.equal(sumColumn(notes.slice(3).map(note => rowWithFormulas(note, [price, half])), price), null);
  assert.equal(sumColumn([], price), null);
});
