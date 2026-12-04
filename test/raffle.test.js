import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  backupReminder,
  buildExportRows,
  createRaffle,
  drawDetails,
  filterTickets,
  mergeStates,
  normalizeState,
  padNumber,
  pageRange,
  parseImportRows,
  parseNumberList,
  summarize,
  validateConfig,
  whatsappLink,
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
  const input = {
    name: 'Rifa', prize: 'TV', price: '5000', count: '50',
    lottery: ' Lotería de Medellín ', drawDate: '2026-12-24', playsWith: '2 últimas cifras del premio mayor',
    contact: ' 300 123 4567 ',
  };
  assert.match(validateConfig(input, { 80: { name: 'Ana', date: '' } }).error, /80/);
  assert.deepEqual(validateConfig(input, { 10: { name: 'Ana', date: '' } }).value, {
    name: 'Rifa', prize: 'TV', price: 5000, count: 50,
    lottery: 'Lotería de Medellín', drawDate: '2026-12-24', playsWith: '2 últimas cifras del premio mayor',
    contact: '300 123 4567',
  });
  assert.equal(validateConfig({ ...input, drawDate: 'mañana' }).value.drawDate, '');
  assert.ok(validateConfig({ ...input, count: '0' }).error);
  assert.ok(validateConfig({ ...input, count: '2.5' }).error);
  assert.equal(validateConfig({ ...input, count: '250000' }).value.count, 250000); // no upper limit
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

test('drawDetails describes lottery, date and winning digits', () => {
  assert.deepEqual(
    drawDetails({ lottery: 'Lotería de Medellín', drawDate: '2026-12-24', playsWith: '2 últimas cifras' }),
    ['Lotería de Medellín', '24 de diciembre de 2026', '2 últimas cifras'],
  );
  assert.deepEqual(drawDetails({ lottery: '', drawDate: '', playsWith: '' }), []);
});

test('normalizeState moves the old free-text draw field into the lottery', () => {
  const [raffle] = normalizeState({ raffles: [{ id: 'a', name: 'Old', draw: '24 dic · Lotería de Medellín' }] }).raffles;
  assert.equal(raffle.lottery, '24 dic · Lotería de Medellín');
  assert.equal(raffle.drawDate, '');
  assert.equal(raffle.contact, ''); // raffles saved before the promo contact existed
  assert.equal('draw' in raffle, false);
});

test('normalizeState keeps raffles larger than the old 10000 limit', () => {
  const state = normalizeState({ raffles: [{ id: 'a', name: 'Big', count: 250000, tickets: { 249999: { name: 'Ana' } } }] });
  assert.equal(state.raffles[0].count, 250000);
  assert.equal(state.raffles[0].tickets[249999].name, 'Ana');
});

test('pageRange splits big boards into pages and clamps the page', () => {
  assert.deepEqual(pageRange(100, 0), { page: 0, pages: 1, start: 0, end: 100 });
  assert.deepEqual(pageRange(1000, 5), { page: 0, pages: 1, start: 0, end: 1000 });
  assert.deepEqual(pageRange(2500, 2), { page: 2, pages: 3, start: 2000, end: 2500 });
  assert.deepEqual(pageRange(2500, 9), { page: 2, pages: 3, start: 2000, end: 2500 });
  assert.deepEqual(pageRange(2500, -1), { page: 0, pages: 3, start: 0, end: 1000 });
});

test('buildExportRows lists only sold numbers on very large raffles', () => {
  const ticket = { name: 'Ana', phone: '', paid: true, date: '' };
  assert.equal(buildExportRows({ count: 10000, tickets: { 5: ticket } }).length, 10001);
  assert.deepEqual(buildExportRows({ count: 250000, tickets: { 5: ticket, 249999: ticket } }).map((row) => row[0]), [
    'Numero', '000005', '249999',
  ]);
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

test('backupReminder speaks up only when sold numbers are missing from the last backup', () => {
  const day = 86_400_000;
  const now = 100 * day;
  const empty = { raffles: [{ tickets: {} }] };
  const sold = { raffles: [{ tickets: {} }, { tickets: { 7: { name: 'Ana' } } }] };
  assert.equal(backupReminder(empty, { changedAt: now, backupAt: 0 }, now), null);
  assert.match(backupReminder(sold, { changedAt: 0, backupAt: 0 }, now), /Aún no has exportado/);
  assert.equal(backupReminder(sold, { changedAt: now - 9 * day, backupAt: now - 8 * day }, now), null); // nothing new
  assert.equal(backupReminder(sold, { changedAt: now, backupAt: now - 6 * day }, now), null); // recent enough
  assert.match(backupReminder(sold, { changedAt: now, backupAt: now - 7.5 * day }, now), /Hace 7 días/);
});

test('filterTickets narrows sold numbers by text and payment status', () => {
  const raffle = { count: 100, tickets: {
    7: { name: 'Ana Pérez', phone: '300 123 4567', paid: true },
    8: { name: 'Luis Gómez', phone: '', paid: false },
    23: { name: 'Marta Ruiz', phone: '3109876543', paid: false },
  } };
  assert.deepEqual(filterTickets(raffle), [7, 8, 23]);
  assert.deepEqual(filterTickets(raffle, ' perez '), [7]); // accents and case do not matter
  assert.deepEqual(filterTickets(raffle, '310'), [23]);
  assert.deepEqual(filterTickets(raffle, '08'), [8]);
  assert.deepEqual(filterTickets(raffle, '', 'pending'), [8, 23]);
  assert.deepEqual(filterTickets(raffle, 'ana', 'pending'), []);
});

test('whatsappLink writes a message that matches the payment status', () => {
  const raffle = { name: 'Rifa', count: 100, price: 5000, tickets: {
    7: { name: 'Ana', phone: '300 123 4567', paid: true },
    8: { name: 'Luis', phone: '+1 (415) 555-0100', paid: false },
    9: { name: 'Sin', phone: '', paid: false },
  } };
  const paid = new URL(whatsappLink(raffle, 7));
  assert.equal(paid.origin + paid.pathname, 'https://wa.me/573001234567'); // Colombian mobile gets its country code
  assert.match(paid.searchParams.get('text'), /Hola Ana, tu número 07 .* ya está pagado/);
  const pending = new URL(whatsappLink(raffle, 8));
  assert.equal(pending.pathname, '/14155550100');
  assert.match(pending.searchParams.get('text'), /Hola Luis, te recuerdo el pago del número 08 .*5\.000/);
  assert.equal(whatsappLink(raffle, 9), null);
});

test('parseNumberList reads extra numbers and reports the ones outside the raffle', () => {
  assert.deepEqual(parseNumberList(' 12, 15 20;07 12', 100), { numbers: [12, 15, 20, 7], invalid: [] });
  assert.deepEqual(parseNumberList('5, 100, x, -1', 100), { numbers: [5], invalid: ['100', 'x', '-1'] });
  assert.deepEqual(parseNumberList('', 100), { numbers: [], invalid: [] });
});

test('normalizeState keeps a valid winner and drops one outside the raffle', () => {
  const state = normalizeState({ raffles: [
    { id: 'a', count: 100, winner: 23 },
    { id: 'b', count: 10, winner: 50 },
    { id: 'c', count: 10 },
  ] });
  assert.deepEqual(state.raffles.map((raffle) => raffle.winner), [23, null, null]);
  assert.equal(createRaffle().winner, null);
});
