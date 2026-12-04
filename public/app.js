import { drawBoard, drawPromo, drawReceipt, drawWinner, PROMO_STYLES } from './images.js';
import {
  backupReminder,
  buildExportRows,
  createRaffle,
  drawDetails,
  filterTickets,
  formatMoney,
  mergeStates,
  normalizeState,
  PAGE_SIZE,
  padNumber,
  pageRange,
  parseImportRows,
  parseNumberList,
  statusLabel,
  summarize,
  validateConfig,
  whatsappLink,
} from './raffle.js';

const STORAGE_KEY = 'rifanolo:v1';
const THEME_KEY = 'rifanolo:theme'; // also read by theme.js
const CHANGED_KEY = 'rifanolo:changed'; // when the data last changed
const BACKUP_KEY = 'rifanolo:backup'; // when a backup was last exported
const IOS_NOTICE_KEY = 'rifanolo:ios-notice'; // set once the iPhone storage warning is dismissed
const CONFIG_FIELDS = ['name', 'prize', 'price', 'count', 'lottery', 'drawDate', 'playsWith', 'contact'];

const $ = (id) => document.getElementById(id);
const today = () => new Date().toLocaleDateString('es-CO');

let state = loadState();
let openNumber = null;
let page = 0; // board page of the active raffle; only matters above PAGE_SIZE numbers
let toastTimer;
let toastAction = null; // what the toast's action button runs, such as undoing a release
let ticketQuery = ''; // search text of the participants list
let ticketStatus = 'all'; // its status filter: 'all', 'paid' or 'pending'
let configAfterNavigate = false; // set when creating a raffle: its settings dialog opens once its view is shown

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

const readStamp = (key) => {
  try { return Number(localStorage.getItem(key)) || 0; } catch { return 0; }
};

const writeStamp = (key) => {
  try { localStorage.setItem(key, Date.now()); } catch { /* storage unavailable */ }
};

let persistRequested = false;

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    writeStamp(CHANGED_KEY);
    // Ask the browser, once per visit, not to evict the data when space runs low. It may decline,
    // and the user can still clear the site data, so backups remain the real safety net.
    if (!persistRequested) navigator.storage?.persist?.().catch(() => {});
    persistRequested = true;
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

const HOME_TITLE = document.title; // the descriptive title written in index.html

function hideToast() {
  if ($('toast').matches(':popover-open')) $('toast').hidePopover();
}

/** `action` adds a button to the message: `{ label, run }`. */
function notify(message, isError = false, action = null) {
  const toast = $('toast');
  $('toast-text').textContent = message;
  toastAction = action;
  $('toast-action').hidden = !action;
  $('toast-action').textContent = action?.label ?? '';
  toast.classList.toggle('toast--error', isError);
  toast.setAttribute('role', isError ? 'alert' : 'status'); // errors interrupt screen readers
  // A popover sits in the top layer, so the message shows above an open dialog. Re-showing raises it again.
  // ponytail: browsers without the Popover API show no toast; add a fallback if those ever matter.
  hideToast();
  toast.showPopover?.();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, isError ? 15000 : action ? 10000 : 6000); // errors take longer to read
}

/** The raffle named in the URL hash, if any. It is the one open in the detail view; no hash shows the list. */
const routedRaffle = () => state.raffles.find((raffle) => raffle.id === location.hash.slice(1));

function render() {
  const raffle = routedRaffle();
  $('list-view').hidden = Boolean(raffle);
  $('detail-view').hidden = !raffle;
  $('back-link').hidden = !raffle;
  document.title = raffle ? `${raffle.name} · RifaNolo` : HOME_TITLE;
  if (raffle) {
    state.activeId = raffle.id;
    renderDetail(raffle);
  } else {
    renderList();
  }
}

/** One card per raffle, linking to its detail view. */
function renderList() {
  renderNotices();
  $('hero').classList.toggle('hero--compact', state.raffles.some((raffle) => Object.keys(raffle.tickets).length > 0));
  $('raffle-list').replaceChildren(...state.raffles.map((raffle) => {
    const totals = summarize(raffle);
    const line = (className, text) => {
      const span = document.createElement('span');
      span.className = className;
      span.textContent = text;
      return span;
    };
    const progress = document.createElement('progress');
    progress.max = raffle.count;
    progress.value = totals.sold;
    progress.setAttribute('aria-label', `Vendidos ${totals.sold} de ${raffle.count}`);

    const card = document.createElement('a');
    card.className = 'raffle-card';
    card.href = `#${raffle.id}`;
    card.append(line('raffle-card__name', raffle.name));
    if (raffle.prize) card.append(line('raffle-card__meta', `Premio: ${raffle.prize}`));
    card.append(
      progress,
      line('raffle-card__meta', `${totals.sold.toLocaleString('es-CO')} de ${raffle.count.toLocaleString('es-CO')} vendidos · ${formatMoney(raffle.price)} por número`),
      line('raffle-card__meta', `Recaudado ${formatMoney(totals.collected)} · Por cobrar ${formatMoney(totals.receivable)}`),
    );
    const draw = drawDetails(raffle).slice(0, 2).join(' · ');
    if (draw) card.append(line('raffle-card__meta', draw));
    if (raffle.winner !== null) card.append(line('raffle-card__meta', winnerText(raffle)));

    const item = document.createElement('li');
    item.append(card);
    return item;
  }));
}

// Safari drops a site's storage after seven days without a visit, unless the site is on the home screen.
const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isInstalled = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

function renderNotices() {
  const reminder = backupReminder(state, { changedAt: readStamp(CHANGED_KEY), backupAt: readStamp(BACKUP_KEY) }, Date.now());
  $('backup-notice').hidden = !reminder;
  $('backup-notice-text').textContent = reminder ?? '';
  $('ios-notice').hidden = !isIos || isInstalled() || readStamp(IOS_NOTICE_KEY) > 0;
}

/** Who won, in one sentence. Only for raffles with a drawn number. */
function winnerText(raffle) {
  const label = padNumber(raffle.winner, raffle.count);
  const ticket = raffle.tickets[raffle.winner];
  if (!ticket) return `Salió el número ${label}, que nadie compró.`;
  return `Ganó el número ${label}: ${ticket.name}${ticket.paid ? '' : ' (pendiente de pago)'}.`;
}

function renderDetail(raffle) {
  const totals = summarize(raffle);
  const hasWinner = raffle.winner !== null;
  $('winner-banner').hidden = !hasWinner;
  $('winner-text').textContent = hasWinner ? winnerText(raffle) : '';
  $('set-winner').textContent = hasWinner ? 'Cambiar ganador' : 'Registrar ganador';

  $('raffle-title').textContent = raffle.name;
  $('raffle-summary').textContent =
    [raffle.prize, `${formatMoney(raffle.price)} por número`, ...drawDetails(raffle)].filter(Boolean).join(' · ');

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
    if (number === raffle.winner) cell.classList.add('cell--winner');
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

  renderTickets(raffle);
}

/** The participants list, narrowed by the search box and the status filter. */
function renderTickets(raffle) {
  const hasTickets = Object.keys(raffle.tickets).length > 0;
  const shown = filterTickets(raffle, ticketQuery, ticketStatus);
  $('ticket-empty').hidden = hasTickets;
  $('ticket-table').hidden = !hasTickets;
  $('ticket-none').hidden = shown.length > 0;
  $('ticket-list').replaceChildren(...shown.map((number) => {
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
    // The phone is a link so it can be dialed with one tap.
    const phone = document.createElement('a');
    phone.href = `tel:${ticket.phone.replace(/[^\d+]/g, '')}`;
    phone.textContent = ticket.phone;
    row.insertCell().append(...(ticket.phone ? [phone] : []));
    row.insertCell().append(badge);
    row.insertCell().textContent = ticket.date;
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'secondary';
    edit.textContent = 'Editar';
    edit.setAttribute('aria-label', `Editar número ${button.textContent}, ${ticket.name}`);
    row.insertCell().append(edit);
    row.dataset.number = number; // the whole row opens the ticket, see onNumberClick
    row.setAttribute('role', 'row');
    for (const cell of row.cells) cell.setAttribute('role', 'cell');
    return row;
  }));
}

/**
 * Asks the user to confirm in a modal dialog. Resolves to true only when they accept;
 * Cancel, Escape and navigating away all resolve to false.
 */
function confirmAction({ title, message, confirmLabel, danger = false }) {
  const dialog = $('confirm-dialog');
  $('confirm-title').textContent = title;
  $('confirm-message').textContent = message;
  $('confirm-accept').textContent = confirmLabel;
  $('confirm-accept').className = danger ? 'danger-solid' : '';
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true });
  });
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
  fields.extra.value = '';
  $('ticket-extra-field').hidden = Boolean(ticket); // more numbers can be added only while selling
  const chat = ticket ? whatsappLink(raffle, number) : null;
  $('ticket-whatsapp').hidden = !chat;
  $('ticket-whatsapp').href = chat ?? '';
  $('ticket-receipt').hidden = !ticket;
  $('ticket-release').hidden = !ticket;
  if (!$('ticket-dialog').open) $('ticket-dialog').showModal();
}

function onNumberClick(event) {
  if (event.target.closest('a')) return; // the phone link dials instead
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
  // The same person can take several numbers in one go.
  const extra = parseNumberList(fields.extra.value, raffle.count);
  const taken = extra.numbers.filter((number) => number !== openNumber && raffle.tickets[number]);
  const pad = (number) => padNumber(number, raffle.count);
  if (extra.invalid.length) return notify(`No se guardó. Estos números no existen en la rifa: ${extra.invalid.join(', ')}.`, true);
  if (taken.length) return notify(`No se guardó. Ya están vendidos: ${taken.map(pad).join(', ')}.`, true);
  const numbers = [...new Set([openNumber, ...extra.numbers])];
  for (const number of numbers) raffle.tickets[number] = { ...ticket };
  commit();
  openTicket(openNumber); // stay on the ticket so the receipt is one tap away
  notify(`${numbers.length > 1 ? 'Números' : 'Número'} ${numbers.map(pad).join(', ')} ${numbers.length > 1 ? 'registrados' : 'registrado'} a ${name} (${statusLabel(ticket).toLowerCase()}).`);
}

async function releaseTicket() {
  const raffle = activeRaffle();
  const label = padNumber(openNumber, raffle.count);
  const number = openNumber;
  const confirmed = await confirmAction({
    title: `¿Liberar el número ${label}?`,
    message: `Se borrará el registro de ${raffle.tickets[number].name} y el número quedará disponible.`,
    confirmLabel: 'Liberar número',
    danger: true,
  });
  if (!confirmed) return;
  const removed = raffle.tickets[number];
  delete raffle.tickets[number];
  commit();
  $('ticket-dialog').close();
  notify(`Número ${label} liberado.`, false, {
    label: 'Deshacer',
    run() {
      if (raffle.tickets[number]) return notify(`El número ${label} ya se registró de nuevo; no se puede deshacer.`, true);
      raffle.tickets[number] = removed;
      commit();
      notify(`Número ${label} devuelto a ${removed.name}.`);
    },
  });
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
  $('image-canvas').setAttribute('aria-label', `${image.title}: vista previa`);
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
    await navigator.share({ files: [file], title: shownImage.title, ...(shownImage.text && { text: shownImage.text }) });
  } catch (error) {
    if (error.name !== 'AbortError') notify('No se pudo compartir. Descarga la imagen y envíala manualmente.', true);
  }
}

function showReceipt() {
  const raffle = activeRaffle();
  const number = openNumber;
  showImage({
    title: raffle.tickets[number].paid ? 'Recibo de compra' : 'Número apartado',
    text: `Número ${padNumber(number, raffle.count)} de la rifa "${raffle.name}".`, // sent along when sharing to a chat
    filename: `recibo-${fileSlug(raffle.name)}-${padNumber(number, raffle.count)}.png`,
    draw: (canvas) => drawReceipt(canvas, raffle, number),
  });
}

/** Also runs when the style changes, to redraw the preview. */
function showPromo() {
  const raffle = activeRaffle();
  const style = document.querySelector('input[name="image-style"]:checked').value;
  showImage({
    title: 'Imagen para promocionar',
    styled: true,
    filename: `promo-${fileSlug(raffle.name)}-${style}.png`,
    draw: (canvas) => drawPromo(canvas, raffle, style),
  });
}

// ---------- Winner ----------

function openWinner() {
  const raffle = activeRaffle();
  const input = $('winner-form').elements.winner;
  input.max = raffle.count - 1;
  input.value = raffle.winner ?? '';
  $('winner-clear').hidden = raffle.winner === null;
  $('winner-dialog').showModal();
}

function setWinner(winner) {
  const raffle = activeRaffle();
  raffle.winner = winner;
  commit();
  $('winner-dialog').close();
  notify(winner === null ? 'Ganador quitado.' : winnerText(raffle));
}

function saveWinner(event) {
  event.preventDefault();
  const winner = Number(event.target.elements.winner.value);
  if (Number.isInteger(winner) && winner >= 0 && winner < activeRaffle().count) setWinner(winner);
}

function showWinnerImage() {
  const raffle = activeRaffle();
  showImage({
    title: 'Resultado de la rifa',
    filename: `ganador-${fileSlug(raffle.name)}.png`,
    text: winnerText(raffle),
    draw: (canvas) => drawWinner(canvas, raffle),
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
  if (replaced.length) {
    const confirmed = await confirmAction({
      title: '¿Reemplazar participantes?',
      message: `${replaced.length} número(s) ya vendidos cambiarán de participante con los datos del archivo.`,
      confirmLabel: 'Cargar y reemplazar',
      danger: true,
    });
    if (!confirmed) return;
  }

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
  writeStamp(BACKUP_KEY);
  renderNotices();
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
  const confirmed = await confirmAction({
    title: '¿Cargar el respaldo?',
    message: `Se cargarán ${imported.raffles.length} rifa(s).${warning}`,
    confirmLabel: 'Cargar respaldo',
    danger: replaced.length > 0,
  });
  if (!confirmed) return;
  state = mergeStates(state, imported);
  commit();
  notify(`${imported.raffles.length} rifa(s) cargadas.`);
}

// ---------- Raffles ----------

/** Opens the settings dialog with the active raffle's current values. */
function openConfig() {
  const raffle = activeRaffle();
  const fields = $('config-form').elements;
  for (const key of CONFIG_FIELDS) fields[key].value = raffle[key];
  $('config-dialog').showModal();
}

function saveConfig(event) {
  event.preventDefault();
  const raffle = activeRaffle();
  const result = validateConfig(Object.fromEntries(new FormData(event.target)), raffle.tickets);
  if (result.error) return notify(result.error, true);
  Object.assign(raffle, result.value);
  if (raffle.winner >= raffle.count) raffle.winner = null; // the drawn number no longer exists
  commit();
  $('config-dialog').close();
  notify('Datos de la rifa guardados.');
}

function newRaffle() {
  const raffle = createRaffle();
  state.raffles.push(raffle);
  save();
  configAfterNavigate = true; // a new raffle starts by filling in its details
  location.hash = raffle.id; // opens its detail view, see onNavigate
}

async function deleteRaffle() {
  const raffle = activeRaffle();
  const confirmed = await confirmAction({
    title: `¿Eliminar "${raffle.name}"?`,
    message: 'Se borrará la rifa con todos sus participantes. Esta acción no se puede deshacer.',
    confirmLabel: 'Eliminar rifa',
    danger: true,
  });
  if (!confirmed) return;
  state.raffles = state.raffles.filter((item) => item !== raffle);
  if (state.raffles.length === 0) state.raffles.push(createRaffle());
  state.activeId = state.raffles[0].id;
  save();
  location.hash = ''; // back to the list
  render();
  notify(`Rifa "${raffle.name}" eliminada.`);
}

/** Runs when the URL hash changes: a card was opened, or the user went back to the list. */
function onNavigate() {
  page = 0;
  ticketQuery = '';
  ticketStatus = 'all';
  $('ticket-search').value = '';
  $('ticket-status').querySelector('[value="all"]').checked = true;
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  render();
  scrollTo(0, 0);
  if (configAfterNavigate && routedRaffle()) {
    openConfig();
    $('config-form').elements.name.select();
  }
  configAfterNavigate = false;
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

addEventListener('hashchange', onNavigate);
$('page-prev').addEventListener('click', () => changePage(-1));
$('page-next').addEventListener('click', () => changePage(1));
$('goto-form').addEventListener('submit', goToNumber);
$('theme-toggle').addEventListener('click', toggleTheme);
$('theme-toggle').hidden = !CSS.supports('color', 'light-dark(#000, #fff)'); // themes need this CSS function
darkQuery.addEventListener('change', renderThemeToggle);
renderThemeToggle();
$('new-raffle').addEventListener('click', newRaffle);
$('hero-new').addEventListener('click', newRaffle);
$('backup-notice-export').addEventListener('click', exportBackup);
$('ios-notice-dismiss').addEventListener('click', () => {
  writeStamp(IOS_NOTICE_KEY);
  renderNotices();
});
$('delete-raffle').addEventListener('click', deleteRaffle);
$('edit-raffle').addEventListener('click', openConfig);
$('config-form').addEventListener('submit', saveConfig);
$('board').addEventListener('click', onNumberClick);
$('ticket-list').addEventListener('click', onNumberClick);
$('ticket-form').addEventListener('submit', saveTicket);
$('ticket-receipt').addEventListener('click', showReceipt);
$('ticket-release').addEventListener('click', releaseTicket);
$('ticket-search').addEventListener('input', (event) => {
  ticketQuery = event.target.value;
  renderTickets(activeRaffle());
});
$('ticket-status').addEventListener('change', (event) => {
  ticketStatus = event.target.value;
  renderTickets(activeRaffle());
});
$('image-download').addEventListener('click', downloadImage);
$('image-share').addEventListener('click', shareImage);
$('export-image').addEventListener('click', showBoardImage);
// Promo styles are picked from chips that preview each style's colors.
$('image-style').replaceChildren(...PROMO_STYLES.map((style, index) => {
  const input = document.createElement('input');
  Object.assign(input, { type: 'radio', name: 'image-style', value: style.id, checked: index === 0, className: 'sr-only' });
  const swatch = document.createElement('span');
  swatch.className = 'chip__swatch';
  swatch.style.background = `linear-gradient(135deg, ${style.background.join(', ')})`;
  const body = document.createElement('span');
  body.className = 'chip__body';
  body.append(swatch, style.label);
  const chip = document.createElement('label');
  chip.className = 'chip';
  chip.append(input, body);
  return chip;
}));
$('toast-close').addEventListener('click', hideToast);
$('toast-action').addEventListener('click', () => {
  const action = toastAction;
  hideToast();
  action?.run();
});
$('set-winner').addEventListener('click', openWinner);
$('winner-form').addEventListener('submit', saveWinner);
$('winner-clear').addEventListener('click', () => setWinner(null));
$('winner-image').addEventListener('click', showWinnerImage);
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

// Lets the app open without a connection, see sw.js.
navigator.serviceWorker?.register('sw.js').catch(() => { /* offline use is a bonus, not a requirement */ });

render();
