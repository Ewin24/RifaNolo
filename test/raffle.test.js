import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  buildExportRows,
  createRaffle,
  mergeStates,
  normalizeState,
  padNumber,
  parseImportRows,
  summarize,
  validateConfig,
} from '../public/raffle.js';

// The vendored build is a classic browser script that defines a global XLSX.
const vendorSource = readFileSync(new URL('../public/vendor/xlsx.mini.min.js', import.meta.url), 'utf8');
const XLSX = new Function(`${vendorSource}; return XLSX;`)();

test('padNumber pads to the width of the highest number', () => {
  assert.equal(padNumber(7, 100), '07');
  assert.equal(padNumber(7, 1000), '007');
  assert.equal(padNumber(7, 10), '7');
});

test('parseImportRows loads valid rows and reports invalid ones', () => {
  const rows = [
    ['Número', 'Participante', 'Fecha'],
    ['07', ' Ana ', '1/12/2026'],
    ['08', '', ''], // free number: ignored silently
    ['150', 'Out of range', ''],
    ['abc', 'Not a number', ''],
    ['7', 'Duplicate', ''],
  ];
  const { tickets, skipped } = parseImportRows(rows, 100);
  // A sheet without a status column keeps the previous meaning: listed numbers are paid.
  assert.deepEqual(tickets, { 7: { name: 'Ana', phone: '', paid: true, date: '1/12/2026' } });
  assert.equal(skipped.length, 3);
});

test('parseImportRows reads phone and payment status', () => {
  const rows = [
    ['Numero', 'Participante', 'Teléfono', 'Estado'],
    ['1', 'Ana', '3001234567', 'Pagado'],
    ['2', 'Luis', '', 'Pendiente'],
    ['3', 'Eva', '', ''],
  ];
  assert.deepEqual(parseImportRows(rows, 100).tickets, {
    1: { name: 'Ana', phone: '3001234567', paid: true, date: '' },
    2: { name: 'Luis', phone: '', paid: false, date: '' },
    3: { name: 'Eva', phone: '', paid: false, date: '' },
  });
});

test('summarize counts paid and pending money separately', () => {
  const raffle = { count: 100, price: 5000, tickets: {
    1: { name: 'Ana', paid: true }, 2: { name: 'Luis', paid: false }, 3: { name: 'Eva', paid: true },
  } };
  assert.deepEqual(summarize(raffle), { sold: 3, paid: 2, pending: 1, collected: 10000, receivable: 5000 });
});

test('parseImportRows rejects a sheet without the required columns', () => {
  assert.throws(() => parseImportRows([['Foo', 'Bar']], 100), /Numero/);
});

test('validateConfig rejects shrinking below a sold number', () => {
  const input = { name: 'Rifa', prize: 'TV', price: '5000', count: '50', draw: '' };
  assert.match(validateConfig(input, { 80: { name: 'Ana', date: '' } }).error, /80/);
  assert.deepEqual(validateConfig(input, { 10: { name: 'Ana', date: '' } }).value, {
    name: 'Rifa', prize: 'TV', price: 5000, count: 50, draw: '',
  });
  assert.ok(validateConfig({ ...input, count: '0' }).error);
  assert.ok(validateConfig({ ...input, price: '-1' }).error);
  assert.ok(validateConfig({ ...input, name: '  ' }).error);
});

test('normalizeState rejects garbage and drops invalid tickets', () => {
  assert.throws(() => normalizeState(null));
  assert.throws(() => normalizeState({ raffles: [] }));
  const state = normalizeState({
    activeId: 'missing',
    raffles: [{ id: 'a', name: 'Rifa', count: 10, price: 1000, tickets: {
      3: { name: 'Ana', date: 'x' }, 99: { name: 'Out of range' }, 4: { name: '' }, foo: { name: 'Bad key' },
      5: { name: 'Luis', phone: '300', paid: false, date: 'y' },
    } }],
  });
  assert.equal(state.activeId, 'a');
  // Tickets saved before payment tracking existed count as paid.
  assert.deepEqual(state.raffles[0].tickets, {
    3: { name: 'Ana', phone: '', paid: true, date: 'x' },
    5: { name: 'Luis', phone: '300', paid: false, date: 'y' },
  });
});

test('mergeStates replaces raffles with the same id and keeps the rest', () => {
  const current = { version: 1, activeId: 'a', raffles: [{ id: 'a', name: 'old' }, { id: 'b', name: 'keep' }] };
  const imported = { version: 1, activeId: 'a', raffles: [{ id: 'a', name: 'new' }] };
  assert.deepEqual(mergeStates(current, imported).raffles.map((r) => r.name), ['keep', 'new']);
});

test('exported Excel file round-trips through the vendored SheetJS build', () => {
  const raffle = { ...createRaffle(), count: 100, tickets: {
    7: { name: '=Ana', phone: '3001234567', paid: true, date: '1/12/2026' },
    8: { name: 'Luis', phone: '', paid: false, date: '2/12/2026' },
  } };
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(buildExportRows(raffle)), 'Lista');
  const read = XLSX.read(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }));
  const rows = XLSX.utils.sheet_to_json(read.Sheets[read.SheetNames[0]], { header: 1, raw: false, defval: '' });
  assert.equal(rows.length, 101);
  assert.deepEqual(parseImportRows(rows, 100).tickets, raffle.tickets);
});
