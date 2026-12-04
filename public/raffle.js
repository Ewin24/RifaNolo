// Pure raffle logic: no DOM access, so it can be tested with `node --test`.

export const MAX_COUNT = 10000;
const MAX_TEXT = 120;

const NUMBER_HEADERS = ['numero', 'número', 'number', 'nro', 'no', '#'];
const NAME_HEADERS = ['participante', 'nombre', 'comprador', 'name'];
const DATE_HEADERS = ['fecha', 'date'];

const text = (value) => String(value ?? '').trim().slice(0, MAX_TEXT);

/** Numbers go from 0 to count-1, padded to the width of the highest one (100 -> "00".."99"). */
export function padNumber(number, count) {
  return String(number).padStart(String(count - 1).length, '0');
}

export function createRaffle() {
  return { id: crypto.randomUUID(), name: 'Nueva rifa', prize: '', price: 0, count: 100, draw: '', tickets: {} };
}

/** Validates the raffle settings form. Returns `{ value }` or `{ error }`. */
export function validateConfig(input, tickets = {}) {
  const name = text(input.name);
  const price = Number(input.price);
  const count = Number(input.count);
  if (!name) return { error: 'El nombre de la rifa es obligatorio.' };
  if (!Number.isFinite(price) || price < 0) return { error: 'El valor debe ser un número mayor o igual a 0.' };
  if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) {
    return { error: `La cantidad de números debe estar entre 1 y ${MAX_COUNT}.` };
  }
  const highestSold = Object.keys(tickets).reduce((max, key) => Math.max(max, Number(key)), -1);
  if (highestSold >= count) {
    return { error: `No se puede reducir la cantidad: el número ${highestSold} ya está vendido.` };
  }
  return { value: { name, prize: text(input.prize), price, count, draw: text(input.draw) } };
}

/** Rows for the Excel list. The same layout is accepted back by `parseImportRows`. */
export function buildExportRows(raffle) {
  const rows = [['Numero', 'Participante', 'Fecha']];
  for (let number = 0; number < raffle.count; number++) {
    const ticket = raffle.tickets[number];
    rows.push([padNumber(number, raffle.count), ticket?.name ?? '', ticket?.date ?? '']);
  }
  return rows;
}

/**
 * Reads spreadsheet rows (array of arrays, header first) into tickets.
 * Rows without a participant are free numbers and are ignored.
 */
export function parseImportRows(rows, count) {
  const header = (rows[0] ?? []).map((cell) => String(cell).trim().toLowerCase());
  const column = (names) => header.findIndex((cell) => names.includes(cell));
  const numberColumn = column(NUMBER_HEADERS);
  const nameColumn = column(NAME_HEADERS);
  const dateColumn = column(DATE_HEADERS);
  if (numberColumn < 0 || nameColumn < 0) {
    throw new Error('La primera fila del archivo debe tener las columnas "Numero" y "Participante".');
  }

  const tickets = {};
  const skipped = [];
  rows.slice(1).forEach((row, index) => {
    const name = text(row[nameColumn]);
    if (!name) return;
    const rawNumber = String(row[numberColumn] ?? '').trim();
    const number = Number(rawNumber);
    const line = index + 2;
    if (rawNumber === '' || !Number.isInteger(number) || number < 0 || number >= count) {
      skipped.push(`fila ${line} (número inválido "${rawNumber}")`);
    } else if (tickets[number]) {
      skipped.push(`fila ${line} (número ${rawNumber} repetido)`);
    } else {
      tickets[number] = { name, date: dateColumn < 0 ? '' : text(row[dateColumn]) };
    }
  });
  return { tickets, skipped };
}

function normalizeRaffle(raw) {
  const count = Number.isInteger(raw?.count) && raw.count >= 1 && raw.count <= MAX_COUNT ? raw.count : 100;
  const tickets = {};
  for (const [key, ticket] of Object.entries(raw?.tickets ?? {})) {
    const number = Number(key);
    const name = typeof ticket?.name === 'string' ? text(ticket.name) : '';
    if (key.trim() !== '' && Number.isInteger(number) && number >= 0 && number < count && name) {
      tickets[number] = { name, date: typeof ticket.date === 'string' ? text(ticket.date) : '' };
    }
  }
  return {
    id: typeof raw?.id === 'string' && raw.id ? raw.id : crypto.randomUUID(),
    name: text(raw?.name) || 'Rifa',
    prize: text(raw?.prize),
    price: Number.isFinite(raw?.price) && raw.price >= 0 ? raw.price : 0,
    count,
    draw: text(raw?.draw),
    tickets,
  };
}

/** Validates untrusted data (browser storage or a backup file) into a clean state. Throws if unusable. */
export function normalizeState(data) {
  if (!data || !Array.isArray(data.raffles) || data.raffles.length === 0) {
    throw new Error('El archivo no contiene rifas válidas.');
  }
  const byId = new Map(data.raffles.map(normalizeRaffle).map((raffle) => [raffle.id, raffle]));
  const raffles = [...byId.values()];
  const activeId = byId.has(data.activeId) ? data.activeId : raffles[0].id;
  return { version: 1, activeId, raffles };
}

/** Imported raffles replace the ones with the same id; all others are kept. */
export function mergeStates(current, imported) {
  const importedIds = new Set(imported.raffles.map((raffle) => raffle.id));
  const kept = current.raffles.filter((raffle) => !importedIds.has(raffle.id));
  return { version: 1, activeId: imported.activeId, raffles: [...kept, ...imported.raffles] };
}
