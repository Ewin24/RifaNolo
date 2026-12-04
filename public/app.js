import { drawBoard, drawPromo, drawReceipt, PROMO_STYLES } from './images.js';
import {
  buildExportRows,
  createRaffle,
  formatMoney,
  mergeStates,
  normalizeState,
  PAGE_SIZE,
  padNumber,
  pageRange,
  parseImportRows,
  statusLabel,
  summarize,
  validateConfig,
} from './raffle.js';

const STORAGE_KEY = 'rifanolo:v1';
const THEME_KEY = 'rifanolo:theme'; // also read by theme.js
const CONFIG_FIELDS = ['name', 'prize', 'price', 'count', 'lottery', 'drawDate', 'playsWith', 'contact'];

const $ = (id) => document.getElementById(id);
const today = () => new Date().toLocaleDateString('es-CO');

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

  $('stats').replaceChildren(...[
    ['Vendidos', `${totals.sold} de ${raffle.count}`],
    ['Pagados', totals.paid],
    ['Pendientes', totals.pending],
    ['Recaudado', formatMoney(totals.collected)],
    ['Por cobrar', formatMoney(totals.receivable)],
  ].map(([label, value]) => {
    const stat = document.createElement('div');
    stat.className = 'stat';
    stat.append(document.createElement('dt'), document.createElement('dd'));
    stat.firstChild.textContent = label;
    stat.lastChild.textContent = value;
    return stat;
  }));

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
    button.className = 'secondary';
    button.dataset.number = number;
    button.textContent = padNumber(number, raffle.count);
    const badge = document.createElement('span');
    badge.className = ticket.paid ? 'badge badge--paid' : 'badge badge--pending';
    badge.textContent = ticket.paid ? 'Pagado' : 'Pendiente';
    row.insertCell().append(button);
    row.insertCell().textContent = ticket.name;
    row.insertCell().textContent = ticket.phone;
    row.insertCell().append(badge);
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

let shownImage = null; // { title, filename, draw(canvas), styled? } currently in the image dialog

function download(blob, filename) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

const fileSlug = (name) => name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'rifa';

/** Opens the preview dialog, from where every generated image is downloaded or shared. */
function showImage(image) {
  shownImage = image;
  $('image-title').textContent = image.title;
  $('image-style-field').hidden = !image.styled;
  image.draw($('image-canvas'));
  if (!$('image-dialog').open) $('image-dialog').showModal();
}

function shownImageFile() {
  return new Promise((resolve) => {
    $('image-canvas').toBlob((blob) => resolve(new File([blob], shownImage.filename, { type: 'image/png' })), 'image/png');
  });
}

async function downloadImage() {
  const file = await shownImageFile();
  download(file, file.name);
}

async function shareImage() {
  const file = await shownImageFile();
  try {
    await navigator.share({ files: [file], title: shownImage.title });
  } catch (error) {
    if (error.name !== 'AbortError') notify('No se pudo compartir. Descarga la imagen y envíala manualmente.', true);
  }
}

function showReceipt() {
  const raffle = activeRaffle();
  const number = openNumber;
  showImage({
    title: raffle.tickets[number].paid ? 'Recibo de compra' : 'Número apartado',
    filename: `recibo-${fileSlug(raffle.name)}-${padNumber(number, raffle.count)}.png`,
    draw: (canvas) => drawReceipt(canvas, raffle, number),
  });
}

/** Also runs when the style changes, to redraw the preview. */
function showPromo() {
  const raffle = activeRaffle();
  const style = $('image-style').value;
  showImage({
    title: 'Imagen para promocionar',
    styled: true,
    filename: `promo-${fileSlug(raffle.name)}-${style}.png`,
    draw: (canvas) => drawPromo(canvas, raffle, style),
  });
}

function showBoardImage() {
  const raffle = activeRaffle();
  const range = pageRange(raffle.count, page);
  const suffix = range.pages > 1 ? `-${padNumber(range.start, raffle.count)}-${padNumber(range.end - 1, raffle.count)}` : '';
  showImage({
    title: 'Imagen del tablero',
    filename: `tablero-${fileSlug(raffle.name)}${suffix}.png`,
    draw: (canvas) => drawBoard(canvas, raffle, range),
  });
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
$('image-download').addEventListener('click', downloadImage);
$('image-share').addEventListener('click', shareImage);
$('export-image').addEventListener('click', showBoardImage);
$('image-style').replaceChildren(...PROMO_STYLES.map((style) => new Option(style.label, style.id)));
$('image-style').addEventListener('change', showPromo);
$('export-promo').addEventListener('click', showPromo);
$('export-excel').addEventListener('click', exportExcel);
$('export-backup').addEventListener('click', exportBackup);
bindFilePicker('import-excel', 'import-excel-file', importExcel);
bindFilePicker('import-backup', 'import-backup-file', importBackup);
for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}

// Sharing files (e.g. to WhatsApp) only exists on some browsers, mostly mobile.
const probe = new File([], 'probe.png', { type: 'image/png' });
$('image-share').hidden = !navigator.canShare?.({ files: [probe] });

render();
