import {
  buildExportRows,
  createRaffle,
  drawDetails,
  mergeStates,
  normalizeState,
  PAGE_SIZE,
  padNumber,
  pageRange,
  parseImportRows,
  summarize,
  validateConfig,
} from './raffle.js';

const STORAGE_KEY = 'rifanolo:v1';
const THEME_KEY = 'rifanolo:theme'; // also read by theme.js
const ACCENT = '#0f766e';
const PENDING = '#b45309';
const INK = '#1f2937';
const MUTED = '#6b7280';
const LINE = '#d1d5db';
const FONT = 'system-ui, sans-serif';
const CONFIG_FIELDS = ['name', 'prize', 'price', 'count', 'lottery', 'drawDate', 'playsWith'];

const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
const $ = (id) => document.getElementById(id);
const today = () => new Date().toLocaleDateString('es-CO');
const statusLabel = (ticket) => (ticket.paid ? 'Pagado' : 'Pendiente de pago');

let state = loadState();
let openNumber = null;
let page = 0; // board page of the active raffle; only matters above PAGE_SIZE numbers
let toastTimer;

// ---------- State ----------

function loadState() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return normalizeState(JSON.parse(raw));
  } catch {
    // Keep unreadable data aside instead of overwriting it on the next save.
    try { if (raw) localStorage.setItem(`${STORAGE_KEY}:corrupt`, raw); } catch { /* storage unavailable */ }
  }
  const raffle = createRaffle();
  return { version: 1, activeId: raffle.id, raffles: [raffle] };
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    notify('No se pudo guardar en este navegador. Exporta un respaldo para no perder los datos.', true);
  }
}

function commit() {
  save();
  render();
}

const activeRaffle = () => state.raffles.find((raffle) => raffle.id === state.activeId);

// ---------- Rendering ----------

function notify(message, isError = false) {
  const toast = $('toast');
  toast.textContent = message;
  toast.classList.toggle('toast--error', isError);
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 7000);
}

function render() {
  const raffle = activeRaffle();
  const sold = Object.keys(raffle.tickets).map(Number).sort((a, b) => a - b);
  const totals = summarize(raffle);

  $('raffle-select').replaceChildren(
    ...state.raffles.map((item) => new Option(item.name, item.id, false, item.id === raffle.id)),
  );

  const fields = $('config-form').elements;
  for (const key of CONFIG_FIELDS) fields[key].value = raffle[key];

  $('stats').textContent = [
    `Vendidos: ${totals.sold} de ${raffle.count}`,
    `Pagados: ${totals.paid}`,
    `Pendientes: ${totals.pending}`,
    `Recaudado: ${money.format(totals.collected)}`,
    `Por cobrar: ${money.format(totals.receivable)}`,
  ].join(' · ');

  const range = pageRange(raffle.count, page);
  page = range.page;
  $('pager').hidden = range.pages === 1;
  $('page-label').textContent =
    `${padNumber(range.start, raffle.count)} a ${padNumber(range.end - 1, raffle.count)} · página ${range.page + 1} de ${range.pages}`;
  $('page-prev').disabled = range.page === 0;
  $('page-next').disabled = range.page === range.pages - 1;
  $('goto-number').max = raffle.count - 1;

  // ponytail: rebuilds the visible page (at most PAGE_SIZE cells) on each change; patch single cells if it feels slow.
  const cells = [];
  for (let number = range.start; number < range.end; number++) {
    const ticket = raffle.tickets[number];
    const label = padNumber(number, raffle.count);
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = ticket ? `cell cell--sold ${ticket.paid ? 'cell--paid' : 'cell--pending'}` : 'cell';
    cell.dataset.number = number;
    cell.textContent = label;
    cell.setAttribute('aria-label', ticket
      ? `Número ${label}, ${statusLabel(ticket).toLowerCase()}, ${ticket.name}`
      : `Número ${label}, disponible`);
    if (ticket) cell.title = ticket.name;
    cells.push(cell);
  }
  const board = $('board');
  board.classList.toggle('board--ten', raffle.count <= 100);
  // Long numbers need wider cells.
  board.style.setProperty('--cell', `${Math.max(2.75, String(raffle.count - 1).length * 0.65 + 1)}rem`);
  board.replaceChildren(...cells);

  $('ticket-list').replaceChildren(...sold.map((number) => {
    const ticket = raffle.tickets[number];
    const row = document.createElement('tr');
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.number = number;
    button.textContent = padNumber(number, raffle.count);
    row.insertCell().append(button);
    row.insertCell().textContent = ticket.name;
    row.insertCell().textContent = ticket.phone;
    row.insertCell().textContent = statusLabel(ticket);
    row.insertCell().textContent = ticket.date;
    return row;
  }));
}

// ---------- Theme ----------

const darkQuery = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => (document.documentElement.dataset.theme ?? (darkQuery.matches ? 'dark' : 'light')) === 'dark';

function renderThemeToggle() {
  $('theme-toggle').textContent = isDark() ? 'Modo claro' : 'Modo oscuro';
}

function toggleTheme() {
  const theme = isDark() ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem(THEME_KEY, theme); } catch { /* the choice lasts until the page is closed */ }
  renderThemeToggle();
}

// ---------- Tickets ----------

function openTicket(number) {
  const raffle = activeRaffle();
  const ticket = raffle.tickets[number];
  openNumber = number;
  const status = ticket ? statusLabel(ticket).toLowerCase() : 'disponible';
  $('ticket-title').textContent = `Número ${padNumber(number, raffle.count)} · ${status}`;
  const fields = $('ticket-form').elements;
  fields.participant.value = ticket?.name ?? '';
  fields.phone.value = ticket?.phone ?? '';
  fields.paid.checked = ticket?.paid ?? false;
  $('ticket-receipt').hidden = !ticket;
  $('ticket-release').hidden = !ticket;
  if (!$('ticket-dialog').open) $('ticket-dialog').showModal();
}

function onNumberClick(event) {
  const target = event.target.closest('[data-number]');
  if (target) openTicket(Number(target.dataset.number));
}

function changePage(step) {
  page += step;
  render();
}

function goToNumber(event) {
  event.preventDefault();
  const raffle = activeRaffle();
  const number = Number($('goto-number').value);
  if (!Number.isInteger(number) || number < 0 || number >= raffle.count) {
    return notify(`El número debe estar entre 0 y ${raffle.count - 1}.`, true);
  }
  page = Math.floor(number / PAGE_SIZE);
  render();
  openTicket(number);
}

function saveTicket(event) {
  event.preventDefault();
  const raffle = activeRaffle();
  const fields = event.target.elements;
  const name = fields.participant.value.trim();
  if (!name) return;
  const ticket = {
    name,
    phone: fields.phone.value.trim(),
    paid: fields.paid.checked,
    date: raffle.tickets[openNumber]?.date || today(),
  };
  raffle.tickets[openNumber] = ticket;
  commit();
  openTicket(openNumber); // stay on the ticket so the receipt is one tap away
  notify(`Número ${padNumber(openNumber, raffle.count)} registrado a ${name} (${statusLabel(ticket).toLowerCase()}).`);
}

function releaseTicket() {
  const raffle = activeRaffle();
  const label = padNumber(openNumber, raffle.count);
  if (!confirm(`¿Liberar el número ${label}? Se borrará el participante.`)) return;
  delete raffle.tickets[openNumber];
  commit();
  $('ticket-dialog').close();
  notify(`Número ${label} liberado.`);
}

// ---------- Images ----------

function download(blob, filename) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

const fileSlug = (name) => name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'rifa';
const canvasBlob = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));

function drawReceipt(canvas, raffle, number) {
  const ticket = raffle.tickets[number];
  const label = padNumber(number, raffle.count);
  const width = 600;
  const margin = 40;
  const rows = [
    ['Participante', ticket.name],
    ['Teléfono', ticket.phone],
    ['Valor', money.format(raffle.price)],
    ['Estado', statusLabel(ticket)],
    ['Premio', raffle.prize],
    ['Sorteo', drawDetails(raffle).slice(0, 2).join(' · ')],
    ['Gana con', raffle.playsWith],
    ['Fecha de compra', ticket.date],
    ['Recibo', `${raffle.id.slice(0, 8).toUpperCase()}-${label}`],
  ].filter(([, value]) => value);

  canvas.width = width;
  canvas.height = 340 + rows.length * 56;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, canvas.height);
  // An unpaid number gets a different title and color so it cannot pass as proof of payment.
  const color = ticket.paid ? ACCENT : PENDING;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, width, 110);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.font = `bold 30px ${FONT}`;
  ctx.fillText(ticket.paid ? 'RECIBO DE COMPRA' : 'NÚMERO APARTADO', width / 2, 50);
  ctx.font = `20px ${FONT}`;
  ctx.fillText(raffle.name, width / 2, 85, width - margin * 2);

  ctx.fillStyle = MUTED;
  ctx.font = `18px ${FONT}`;
  ctx.fillText('Número', width / 2, 160);
  ctx.fillStyle = color;
  ctx.font = `bold 120px ${FONT}`;
  ctx.fillText(label, width / 2, 280, width - margin * 2);

  rows.forEach(([name, value], index) => {
    const y = 350 + index * 56;
    ctx.strokeStyle = LINE;
    ctx.beginPath();
    ctx.moveTo(margin, y - 34);
    ctx.lineTo(width - margin, y - 34);
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillStyle = MUTED;
    ctx.font = `18px ${FONT}`;
    ctx.fillText(name, margin, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = INK;
    ctx.font = `bold 20px ${FONT}`;
    ctx.fillText(value, width - margin, y, 340);
  });
}

/** Draws the numbers `[start, end)`: the whole raffle, or one page of a big one. */
function drawBoard(raffle, { start, end, pages }) {
  const [columns, cell] = raffle.count <= 100 ? [10, 64] : [20, 52];
  const margin = 24;
  const draw = drawDetails(raffle).join(' · ');
  const head = draw ? 158 : 130;
  const legend = 44;
  const { sold, paid, pending } = summarize(raffle);
  const canvas = document.createElement('canvas');
  canvas.width = columns * cell + margin * 2;
  canvas.height = head + Math.ceil((end - start) / columns) * cell + legend + margin;
  const textWidth = canvas.width - margin * 2;

  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = INK;
  ctx.font = `bold 28px ${FONT}`;
  ctx.fillText(raffle.name, margin, 46, textWidth);
  ctx.font = `18px ${FONT}`;
  const details = [`Valor: ${money.format(raffle.price)}`, `Vendidos: ${sold} de ${raffle.count}`];
  if (pages > 1) details.push(`Números ${padNumber(start, raffle.count)} a ${padNumber(end - 1, raffle.count)}`);
  if (raffle.prize) ctx.fillText(`Premio: ${raffle.prize}`, margin, 78, textWidth);
  ctx.fillText(details.join(' · '), margin, 106, textWidth);
  if (draw) ctx.fillText(`Sorteo: ${draw}`, margin, 134, textWidth);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold ${Math.round(cell * 0.3)}px ${FONT}`;
  // Paid: filled dot. Pending: thick ring. Free: thin outline.
  const drawDot = (x, y, radius, ticket) => {
    ctx.beginPath();
    ctx.arc(x, y, ticket && !ticket.paid ? radius - 2 : radius, 0, Math.PI * 2);
    if (ticket?.paid) {
      ctx.fillStyle = ACCENT;
      ctx.fill();
    } else {
      ctx.strokeStyle = ticket ? PENDING : LINE;
      ctx.lineWidth = ticket ? 4 : 1;
      ctx.stroke();
    }
  };
  for (let number = start; number < end; number++) {
    const index = number - start;
    const x = margin + (index % columns) * cell + cell / 2;
    const y = head + Math.floor(index / columns) * cell + cell / 2;
    const ticket = raffle.tickets[number];
    drawDot(x, y, cell / 2 - 4, ticket);
    ctx.fillStyle = ticket?.paid ? '#fff' : INK;
    ctx.fillText(padNumber(number, raffle.count), x, y, cell - 14); // long numbers are squeezed to fit the dot
  }

  const legendY = canvas.height - margin - legend / 2 + 8;
  ctx.textAlign = 'left';
  ctx.font = `16px ${FONT}`;
  ctx.fillStyle = INK;
  drawDot(margin + 12, legendY, 10, { paid: true });
  ctx.fillStyle = INK;
  ctx.fillText(`Pagado (${paid})`, margin + 30, legendY);
  drawDot(margin + 172, legendY, 10, { paid: false });
  ctx.fillText(`Pendiente de pago (${pending})`, margin + 190, legendY);
  return canvas;
}

function showReceipt() {
  drawReceipt($('receipt-canvas'), activeRaffle(), openNumber);
  $('receipt-dialog').showModal();
}

function receiptFile(blob) {
  const raffle = activeRaffle();
  return new File([blob], `recibo-${fileSlug(raffle.name)}-${padNumber(openNumber, raffle.count)}.png`, { type: 'image/png' });
}

async function downloadReceipt() {
  const file = receiptFile(await canvasBlob($('receipt-canvas')));
  download(file, file.name);
}

async function shareReceipt() {
  const file = receiptFile(await canvasBlob($('receipt-canvas')));
  try {
    await navigator.share({ files: [file], title: 'Recibo de compra' });
  } catch (error) {
    if (error.name !== 'AbortError') notify('No se pudo compartir. Descarga el recibo y envíalo manualmente.', true);
  }
}

async function exportBoardImage() {
  const raffle = activeRaffle();
  const range = pageRange(raffle.count, page);
  const suffix = range.pages > 1 ? `-${padNumber(range.start, raffle.count)}-${padNumber(range.end - 1, raffle.count)}` : '';
  download(await canvasBlob(drawBoard(raffle, range)), `tablero-${fileSlug(raffle.name)}${suffix}.png`);
}

// ---------- Excel ----------

function excel() {
  if (!window.XLSX) notify('No se pudo cargar el módulo de Excel. Recarga la página e intenta de nuevo.', true);
  return window.XLSX;
}

function exportExcel() {
  const XLSX = excel();
  if (!XLSX) return;
  const raffle = activeRaffle();
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(buildExportRows(raffle)), 'Lista');
  XLSX.writeFile(book, `${fileSlug(raffle.name)}.xlsx`);
}

async function importExcel(file) {
  const XLSX = excel();
  if (!XLSX) return;
  const raffle = activeRaffle();
  let result;
  try {
    const book = XLSX.read(await file.arrayBuffer());
    const rows = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1, raw: false, defval: '' });
    result = parseImportRows(rows, raffle.count);
  } catch (error) {
    return notify(error.message || 'No se pudo leer el archivo de Excel.', true);
  }

  const numbers = Object.keys(result.tickets);
  if (numbers.length === 0) return notify('El archivo no tiene participantes para cargar.', true);
  const replaced = numbers.filter((key) => raffle.tickets[key] && raffle.tickets[key].name !== result.tickets[key].name);
  if (replaced.length && !confirm(`${replaced.length} número(s) ya vendidos cambiarán de participante. ¿Continuar?`)) return;

  for (const key of numbers) {
    const ticket = result.tickets[key];
    raffle.tickets[key] = { ...ticket, date: ticket.date || raffle.tickets[key]?.date || today() };
  }
  commit();
  const omitted = result.skipped.length ? ` Se omitieron: ${result.skipped.join(', ')}.` : '';
  notify(`${numbers.length} participante(s) cargados.${omitted}`, result.skipped.length > 0);
}

// ---------- Backup ----------

function exportBackup() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  download(blob, `rifanolo-respaldo-${new Date().toISOString().slice(0, 10)}.json`);
}

async function importBackup(file) {
  let imported;
  try {
    imported = normalizeState(JSON.parse(await file.text()));
  } catch {
    return notify('El archivo no es un respaldo válido de RifaNolo.', true);
  }
  const replaced = imported.raffles.filter((raffle) => state.raffles.some((item) => item.id === raffle.id));
  const warning = replaced.length
    ? ` ${replaced.length} de ellas ya existen aquí y serán reemplazadas por las del respaldo.`
    : '';
  if (!confirm(`Se cargarán ${imported.raffles.length} rifa(s).${warning} ¿Continuar?`)) return;
  state = mergeStates(state, imported);
  commit();
  notify(`${imported.raffles.length} rifa(s) cargadas.`);
}

// ---------- Raffles ----------

function saveConfig(event) {
  event.preventDefault();
  const raffle = activeRaffle();
  const result = validateConfig(Object.fromEntries(new FormData(event.target)), raffle.tickets);
  if (result.error) return notify(result.error, true);
  Object.assign(raffle, result.value);
  commit();
  notify('Datos de la rifa guardados.');
}

function newRaffle() {
  const raffle = createRaffle();
  state.raffles.push(raffle);
  state.activeId = raffle.id;
  commit();
  $('config-form').elements.name.select();
}

function deleteRaffle() {
  const raffle = activeRaffle();
  if (!confirm(`¿Eliminar la rifa "${raffle.name}" con todos sus participantes? Esta acción no se puede deshacer.`)) return;
  state.raffles = state.raffles.filter((item) => item !== raffle);
  if (state.raffles.length === 0) state.raffles.push(createRaffle());
  state.activeId = state.raffles[0].id;
  commit();
}

/** Wires a button to a hidden file input and hands the chosen file to `handler`. */
function bindFilePicker(buttonId, inputId, handler) {
  const input = $(inputId);
  $(buttonId).addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const [file] = input.files;
    input.value = ''; // allow choosing the same file again
    if (file) await handler(file);
  });
}

// ---------- Wiring ----------

$('raffle-select').addEventListener('change', (event) => {
  state.activeId = event.target.value;
  page = 0;
  commit();
});
$('page-prev').addEventListener('click', () => changePage(-1));
$('page-next').addEventListener('click', () => changePage(1));
$('goto-form').addEventListener('submit', goToNumber);
$('theme-toggle').addEventListener('click', toggleTheme);
$('theme-toggle').hidden = !CSS.supports('color', 'light-dark(#000, #fff)'); // themes need this CSS function
darkQuery.addEventListener('change', renderThemeToggle);
renderThemeToggle();
$('new-raffle').addEventListener('click', newRaffle);
$('delete-raffle').addEventListener('click', deleteRaffle);
$('config-form').addEventListener('submit', saveConfig);
$('board').addEventListener('click', onNumberClick);
$('ticket-list').addEventListener('click', onNumberClick);
$('ticket-form').addEventListener('submit', saveTicket);
$('ticket-receipt').addEventListener('click', showReceipt);
$('ticket-release').addEventListener('click', releaseTicket);
$('receipt-download').addEventListener('click', downloadReceipt);
$('receipt-share').addEventListener('click', shareReceipt);
$('export-image').addEventListener('click', exportBoardImage);
$('export-excel').addEventListener('click', exportExcel);
$('export-backup').addEventListener('click', exportBackup);
bindFilePicker('import-excel', 'import-excel-file', importExcel);
bindFilePicker('import-backup', 'import-backup-file', importBackup);
for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}

// Sharing files (e.g. to WhatsApp) only exists on some browsers, mostly mobile.
const probe = new File([], 'probe.png', { type: 'image/png' });
$('receipt-share').hidden = !navigator.canShare?.({ files: [probe] });

render();
