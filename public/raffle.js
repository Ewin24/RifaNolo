// Pure raffle logic: no DOM access, so it can be tested with `node --test`.

/** Boards with more numbers than this are shown, and exported as an image, one page at a time. */
export const PAGE_SIZE = 1000;
// ponytail: above this the Excel list holds only sold numbers (a sheet tops out near a million rows).
const FULL_LIST_LIMIT = 10000;
const MAX_TEXT = 120;

const isCount = (value) => Number.isSafeInteger(value) && value >= 1;

const NUMBER_HEADERS = ['numero', 'número', 'number', 'nro', 'no', '#'];
const NAME_HEADERS = ['participante', 'nombre', 'comprador', 'name'];
const DATE_HEADERS = ['fecha', 'date'];
const PHONE_HEADERS = ['telefono', 'teléfono', 'celular', 'phone'];
const STATUS_HEADERS = ['estado', 'pago', 'status'];
const PAID_VALUES = ['pagado', 'pago', 'si', 'sí', 'x', '1', 'true', 'paid'];

const text = (value) => String(value ?? '').trim().slice(0, MAX_TEXT);
const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });

export const formatMoney = (value) => money.format(value);
export const statusLabel = (ticket) => (ticket.paid ? 'Pagado' : 'Pendiente de pago');

/** Numbers go from 0 to count-1, padded to the width of the highest one (100 -> "00".."99"). */
export function padNumber(number, count) {
  return String(number).padStart(String(count - 1).length, '0');
}

export function createRaffle() {
  return {
    id: crypto.randomUUID(),
    name: 'Nueva rifa',
    prize: '',
    price: 0,
    count: 100,
    lottery: '',
    drawDate: '',
    playsWith: '',
    contact: '',
    winner: null, // the number drawn, once the raffle has played
    tickets: {},
  };
}

/** A date input value (`YYYY-MM-DD`), or '' when it is anything else. */
const isoDate = (value) => (/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '');

/** Human-readable draw lines: lottery, date in words, and which digits win. Empty parts are left out. */
export function drawDetails(raffle) {
  const [year, month, day] = raffle.drawDate.split('-').map(Number);
  const date = raffle.drawDate
    ? new Date(year, month - 1, day).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' })
    : '';
  return [raffle.lottery, date, raffle.playsWith].filter(Boolean);
}

/** Validates the raffle settings form. Returns `{ value }` or `{ error }`. */
export function validateConfig(input, tickets = {}) {
  const name = text(input.name);
  const price = Number(input.price);
  const count = Number(input.count);
  if (!name) return { error: 'El nombre de la rifa es obligatorio.' };
  if (!Number.isFinite(price) || price < 0) return { error: 'El valor debe ser un número mayor o igual a 0.' };
  if (!isCount(count)) return { error: 'La cantidad de números debe ser un entero mayor o igual a 1.' };
  const highestSold = Object.keys(tickets).reduce((max, key) => Math.max(max, Number(key)), -1);
  if (highestSold >= count) {
    return { error: `No se puede reducir la cantidad: el número ${highestSold} ya está vendido.` };
  }
  return {
    value: {
      name,
      prize: text(input.prize),
      price,
      count,
      lottery: text(input.lottery),
      drawDate: isoDate(text(input.drawDate)),
      playsWith: text(input.playsWith),
      contact: text(input.contact),
    },
  };
}

/** The slice of numbers `[start, end)` shown on a board page; `page` is clamped to the valid range. */
export function pageRange(count, page) {
  const pages = Math.ceil(count / PAGE_SIZE);
  const current = Math.min(Math.max(page, 0), pages - 1);
  const start = current * PAGE_SIZE;
  return { page: current, pages, start, end: Math.min(start + PAGE_SIZE, count) };
}

/** Sold numbers split by payment status, with the money collected and still owed. */
export function summarize(raffle) {
  const tickets = Object.values(raffle.tickets);
  const paid = tickets.filter((ticket) => ticket.paid).length;
  const pending = tickets.length - paid;
  return { sold: tickets.length, paid, pending, collected: paid * raffle.price, receivable: pending * raffle.price };
}

/** Rows for the Excel list. The same layout is accepted back by `parseImportRows`. */
export function buildExportRows(raffle) {
  const rows = [['Numero', 'Participante', 'Telefono', 'Estado', 'Fecha']];
  const numbers = raffle.count <= FULL_LIST_LIMIT
    ? Array.from({ length: raffle.count }, (_, number) => number)
    : Object.keys(raffle.tickets).map(Number).sort((a, b) => a - b);
  for (const number of numbers) {
    const ticket = raffle.tickets[number];
    const status = ticket ? (ticket.paid ? 'Pagado' : 'Pendiente') : '';
    rows.push([padNumber(number, raffle.count), ticket?.name ?? '', ticket?.phone ?? '', status, ticket?.date ?? '']);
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
  const phoneColumn = column(PHONE_HEADERS);
  const statusColumn = column(STATUS_HEADERS);
  const cell = (row, index) => (index < 0 ? '' : text(row[index]));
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
      tickets[number] = {
        name,
        phone: cell(row, phoneColumn),
        // Without a status column every listed number is paid, as in lists made before payment tracking.
        paid: statusColumn < 0 || PAID_VALUES.includes(cell(row, statusColumn).toLowerCase()),
        date: cell(row, dateColumn),
      };
    }
  });
  return { tickets, skipped };
}

function normalizeRaffle(raw) {
  const count = isCount(raw?.count) ? raw.count : 100;
  const tickets = {};
  for (const [key, ticket] of Object.entries(raw?.tickets ?? {})) {
    const number = Number(key);
    const name = typeof ticket?.name === 'string' ? text(ticket.name) : '';
    if (key.trim() !== '' && Number.isInteger(number) && number >= 0 && number < count && name) {
      tickets[number] = {
        name,
        phone: typeof ticket.phone === 'string' ? text(ticket.phone) : '',
        paid: ticket.paid !== false, // tickets saved before payment tracking count as paid
        date: typeof ticket.date === 'string' ? text(ticket.date) : '',
      };
    }
  }
  return {
    id: typeof raw?.id === 'string' && raw.id ? raw.id : crypto.randomUUID(),
    name: text(raw?.name) || 'Rifa',
    prize: text(raw?.prize),
    price: Number.isFinite(raw?.price) && raw.price >= 0 ? raw.price : 0,
    count,
    lottery: text(raw?.lottery) || text(raw?.draw), // `draw` was the single free-text field of early versions
    drawDate: isoDate(text(raw?.drawDate)),
    playsWith: text(raw?.playsWith),
    contact: text(raw?.contact),
    winner: Number.isInteger(raw?.winner) && raw.winner >= 0 && raw.winner < count ? raw.winner : null,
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
/** Numbers typed as a list ("12, 15 20"), without repeats; entries that are not numbers of the raffle go to `invalid`. */
export function parseNumberList(input, count) {
  const numbers = new Set();
  const invalid = [];
  for (const entry of String(input).split(/[\s,;.]+/).filter(Boolean)) {
    if (/^\d+$/.test(entry) && Number(entry) < count) numbers.add(Number(entry));
    else invalid.push(entry);
  }
  return { numbers: [...numbers], invalid };
}

/** Lowercase and without accents, so "perez" finds "Pérez". */
const fold = (value) => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Sold numbers, ascending, that match a search (name, phone or number) and a status: 'all', 'paid' or 'pending'. */
export function filterTickets(raffle, query = '', status = 'all') {
  const needle = fold(query.trim());
  return Object.keys(raffle.tickets).map(Number).sort((a, b) => a - b).filter((number) => {
    const ticket = raffle.tickets[number];
    if (status !== 'all' && ticket.paid !== (status === 'paid')) return false;
    return !needle || [ticket.name, ticket.phone, padNumber(number, raffle.count)].some((value) => fold(value).includes(needle));
  });
}

/** A WhatsApp chat link with a ready message for whoever holds a number, or null without a usable phone. */
export function whatsappLink(raffle, number) {
  const ticket = raffle.tickets[number];
  let phone = (ticket?.phone ?? '').replace(/\D/g, '');
  // ponytail: a ten-digit number starting with 3 is taken as a Colombian mobile; add a country setting if raffles run elsewhere.
  if (/^3\d{9}$/.test(phone)) phone = `57${phone}`;
  if (phone.length < 10) return null;
  const label = padNumber(number, raffle.count);
  const message = ticket.paid
    ? `Hola ${ticket.name}, tu número ${label} de la rifa "${raffle.name}" ya está pagado. ¡Gracias y mucha suerte!`
    : `Hola ${ticket.name}, te recuerdo el pago del número ${label} de la rifa "${raffle.name}": ${formatMoney(raffle.price)}. ¡Gracias!`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

const DAY_MS = 86_400_000;
const BACKUP_REMINDER_DAYS = 7;

/**
 * The reminder to show when sold numbers are not in a recent backup, or null.
 * `changedAt` and `backupAt` are millisecond timestamps of the last change and the last backup; 0 means never.
 */
export function backupReminder(state, { changedAt, backupAt }, now) {
  if (!state.raffles.some((raffle) => Object.keys(raffle.tickets).length > 0)) return null;
  if (!backupAt) return 'Aún no has exportado un respaldo: tus rifas solo existen en este navegador.';
  const days = Math.floor((now - backupAt) / DAY_MS);
  if (changedAt <= backupAt || days < BACKUP_REMINDER_DAYS) return null;
  return `Hace ${days} días que no exportas un respaldo y hay cambios que no están en él.`;
}

export function mergeStates(current, imported) {
  const importedIds = new Set(imported.raffles.map((raffle) => raffle.id));
  const kept = current.raffles.filter((raffle) => !importedIds.has(raffle.id));
  return { version: 1, activeId: imported.activeId, raffles: [...kept, ...imported.raffles] };
}
