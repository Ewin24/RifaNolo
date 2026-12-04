// Canvas drawings. The receipt and the board are always light, whatever the app theme; the promo has its own styles.
import { drawDetails, formatMoney, padNumber, statusLabel, summarize } from './raffle.js';

const ACCENT = '#0f766e';
const PENDING = '#b45309';
const PENDING_FILL = '#f59e0b';
const FREE_LINE = '#9ca3af';
const INK = '#1f2937';
const MUTED = '#6b7280';
const LINE = '#d1d5db';
const FONT = 'system-ui, sans-serif';

export function drawReceipt(canvas, raffle, number) {
  const ticket = raffle.tickets[number];
  const label = padNumber(number, raffle.count);
  const width = 600;
  const margin = 40;
  const rows = [
    ['Participante', ticket.name],
    ['Teléfono', ticket.phone],
    ['Valor', formatMoney(raffle.price)],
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
export function drawBoard(canvas, raffle, { start, end, pages }) {
  const [columns, cell] = raffle.count <= 100 ? [10, 64] : [20, 52];
  const margin = 24;
  const draw = drawDetails(raffle).join(' · ');
  const head = draw ? 158 : 130;
  const legend = 44;
  const { sold, paid, pending } = summarize(raffle);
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
  const details = [`Valor: ${formatMoney(raffle.price)}`, `Vendidos: ${sold} de ${raffle.count}`];
  if (pages > 1) details.push(`Números ${padNumber(start, raffle.count)} a ${padNumber(end - 1, raffle.count)}`);
  if (raffle.prize) ctx.fillText(`Premio: ${raffle.prize}`, margin, 78, textWidth);
  ctx.fillText(details.join(' · '), margin, 106, textWidth);
  if (draw) ctx.fillText(`Sorteo: ${draw}`, margin, 134, textWidth);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold ${Math.round(cell * 0.3)}px ${FONT}`;
  // Taken numbers are filled, teal when paid and amber while owed; free numbers are an empty outline.
  const drawDot = (x, y, radius, ticket) => {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    if (ticket) {
      ctx.fillStyle = ticket.paid ? ACCENT : PENDING_FILL;
      ctx.fill();
    } else {
      ctx.strokeStyle = FREE_LINE;
      ctx.lineWidth = 1.5;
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
  drawDot(margin + 12, legendY, 10);
  ctx.fillStyle = INK;
  ctx.fillText(`Libre (${raffle.count - sold})`, margin + 30, legendY);
  drawDot(margin + 172, legendY, 10, { paid: true });
  ctx.fillStyle = INK;
  ctx.fillText(`Pagado (${paid})`, margin + 190, legendY);
  drawDot(margin + 332, legendY, 10, { paid: false });
  ctx.fillStyle = INK;
  ctx.fillText(`Pendiente de pago (${pending})`, margin + 350, legendY);
}

// ---------- Result image ----------

/** A square card announcing the drawn number and, when it was sold, who holds it. */
export function drawWinner(canvas, raffle) {
  const size = 1080;
  const middle = size / 2;
  const ticket = raffle.tickets[raffle.winner];
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const background = ctx.createLinearGradient(0, 0, size, size);
  background.addColorStop(0, ACCENT);
  background.addColorStop(1, '#134e4a');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, size, size);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const line = (content, y, font, color = '#fff') => {
    ctx.font = `${font} ${FONT}`;
    ctx.fillStyle = color;
    ctx.fillText(content, middle, y, size - 120);
  };
  line(ticket ? '¡TENEMOS GANADOR!' : 'NÚMERO GANADOR', 130, 'bold 64px');
  line(raffle.name, 215, '40px', '#ccfbf1');

  ctx.beginPath();
  ctx.arc(middle, 500, 190, 0, Math.PI * 2);
  ctx.fillStyle = '#fff';
  ctx.fill();
  line(padNumber(raffle.winner, raffle.count), 510, 'bold 170px', ACCENT);

  line(ticket ? ticket.name : 'Nadie compró este número', 790, 'bold 60px');
  if (raffle.prize) line(`Premio: ${raffle.prize}`, 880, '38px', '#ccfbf1');
  const draw = drawDetails(raffle).slice(0, 2).join(' · ');
  if (draw) line(draw, 950, '32px', '#ccfbf1');
}

// ---------- Promotional image ----------

/** Visual themes for the promotional image. `decor` picks the background ornament. */
export const PROMO_STYLES = [
  {
    id: 'fiesta', label: 'Fiesta', decor: 'confetti',
    background: ['#6d28d9', '#be185d', '#ea580c'],
    ink: '#ffffff', accent: '#fde047', accentInk: '#3b0764',
    panel: 'rgba(255, 255, 255, 0.18)', panelInk: '#ffffff', taken: 'rgba(255, 255, 255, 0.4)',
    font: '"Arial Black", "Segoe UI Black", Impact, sans-serif',
  },
  {
    id: 'elegante', label: 'Elegante', decor: 'frame',
    background: ['#0c0a09', '#292524'],
    ink: '#f5f5f4', accent: '#d4af37', accentInk: '#1c1917',
    panel: 'rgba(212, 175, 55, 0.12)', panelInk: '#f5f5f4', taken: 'rgba(245, 245, 244, 0.35)',
    font: 'Georgia, "Times New Roman", serif',
  },
  {
    id: 'minimal', label: 'Minimalista', decor: 'bars',
    background: ['#ffffff', '#e2e8f0'],
    ink: '#0f172a', accent: '#0f766e', accentInk: '#ffffff',
    panel: '#0f172a', panelInk: '#ffffff', panelAccent: '#5eead4', taken: 'rgba(15, 23, 42, 0.35)',
    font: 'system-ui, "Segoe UI", sans-serif',
  },
  {
    id: 'neon', label: 'Neón', decor: 'glow',
    background: ['#020617', '#1e1b4b'],
    ink: '#f0f9ff', accent: '#22d3ee', accentInk: '#020617',
    panel: 'rgba(34, 211, 238, 0.1)', panelInk: '#f0f9ff', taken: 'rgba(240, 249, 255, 0.35)',
    font: '"Trebuchet MS", "Segoe UI", sans-serif',
  },
];

function wrapText(ctx, text, maxWidth) {
  const lines = [];
  for (const word of text.split(/\s+/)) {
    const candidate = lines.length ? `${lines.at(-1)} ${word}` : word;
    if (lines.length && ctx.measureText(candidate).width <= maxWidth) lines[lines.length - 1] = candidate;
    else lines.push(word);
  }
  return lines;
}

/** Largest font size, stepping down from `size` to `min`, at which the text fits in `maxLines` lines. */
function fitText(ctx, text, fontFor, maxWidth, maxLines, size, min) {
  for (let current = size; current > min; current -= 4) {
    ctx.font = fontFor(current);
    const lines = wrapText(ctx, text, maxWidth);
    if (lines.length <= maxLines && lines.every((line) => ctx.measureText(line).width <= maxWidth)) {
      return { lines, size: current };
    }
  }
  ctx.font = fontFor(min);
  return { lines: wrapText(ctx, text, maxWidth).slice(0, maxLines), size: min };
}

function decorate(ctx, style, width, height) {
  if (style.decor === 'confetti') {
    // Fixed seed: the same raffle always gives the same picture.
    let seed = 7;
    const random = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
    const colors = ['#fde047', '#ffffff', '#34d399', '#60a5fa', '#f9a8d4'];
    ctx.globalAlpha = 0.5;
    for (let index = 0; index < 110; index++) {
      const size = 10 + random() * 24;
      ctx.save();
      ctx.translate(random() * width, random() * height);
      ctx.rotate(random() * Math.PI);
      ctx.fillStyle = colors[index % colors.length];
      if (index % 2) {
        ctx.fillRect(-size / 2, -size / 4, size, size / 2);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, size / 2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  } else if (style.decor === 'frame') {
    ctx.strokeStyle = style.accent;
    ctx.lineWidth = 5;
    ctx.strokeRect(30, 30, width - 60, height - 60);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(46, 46, width - 92, height - 92);
  } else if (style.decor === 'bars') {
    ctx.fillStyle = style.accent;
    ctx.fillRect(0, 0, width, 28);
    ctx.fillRect(0, height - 28, width, 28);
  } else if (style.decor === 'glow') {
    for (const [x, y, color] of [[0, 0, '244, 114, 182'], [width, height, '34, 211, 238']]) {
      const glow = ctx.createRadialGradient(x, y, 0, x, y, 760);
      glow.addColorStop(0, `rgba(${color}, 0.5)`);
      glow.addColorStop(1, `rgba(${color}, 0)`);
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);
    }
  }
}

/**
 * Draws a shareable promotional image in the given style: name, prize, price, draw and contact.
 * Raffles of up to 100 numbers also show which numbers are still available.
 */
export function drawPromo(canvas, raffle, styleId) {
  const style = PROMO_STYLES.find((item) => item.id === styleId) ?? PROMO_STYLES[0];
  const width = 1080;
  const margin = 80;
  const inner = width - margin * 2;
  const center = width / 2;
  const fontFor = (weight) => (size) => `${weight} ${size}px ${style.font}`;
  const showBoard = raffle.count <= 100;
  const available = raffle.count - Object.keys(raffle.tickets).length;

  // The content is drawn on a tall scratch canvas first; its final height decides the image size.
  const scratch = document.createElement('canvas');
  scratch.width = width;
  scratch.height = 4000;
  const ctx = scratch.getContext('2d');
  ctx.textAlign = 'center';
  let y = 40;
  const write = (text, { size, min = size, maxLines = 1, color, weight = 'bold', spacing = 0 }) => {
    ctx.letterSpacing = `${spacing}px`;
    const fitted = fitText(ctx, text, fontFor(weight), inner, maxLines, size, min);
    ctx.fillStyle = color;
    for (const line of fitted.lines) {
      y += fitted.size * 1.18;
      ctx.fillText(line, center, y, inner);
    }
    ctx.letterSpacing = '0px';
  };

  write('GRAN RIFA', { size: 46, color: style.accent, spacing: 14 });
  y += 10;
  if (style.decor === 'glow') {
    ctx.shadowColor = style.accent;
    ctx.shadowBlur = 28;
  }
  write(raffle.name, { size: 104, min: 56, maxLines: 2, color: style.ink });
  ctx.shadowBlur = 0;
  y += 56;

  if (raffle.prize) {
    const padding = 44;
    const prize = fitText(ctx, raffle.prize, fontFor('bold'), inner - padding * 2, 3, 96, 48);
    const lineHeight = prize.size * 1.18;
    const panelHeight = 96 + prize.lines.length * lineHeight + padding;
    ctx.fillStyle = style.panel;
    ctx.beginPath();
    ctx.roundRect(margin, y, inner, panelHeight, 36);
    ctx.fill();
    ctx.letterSpacing = '8px';
    ctx.font = fontFor('bold')(32);
    ctx.fillStyle = style.panelAccent ?? style.accent;
    ctx.fillText('PREMIO', center, y + 68);
    ctx.letterSpacing = '0px';
    ctx.font = fontFor('bold')(prize.size);
    ctx.fillStyle = style.panelInk;
    prize.lines.forEach((line, index) => {
      ctx.fillText(line, center, y + 84 + (index + 0.85) * lineHeight, inner - padding * 2);
    });
    y += panelHeight + 48;
  }

  const price = `${formatMoney(raffle.price)} por número`;
  ctx.font = fontFor('bold')(56);
  const pillWidth = Math.min(inner, ctx.measureText(price).width + 110);
  ctx.fillStyle = style.accent;
  ctx.beginPath();
  ctx.roundRect(center - pillWidth / 2, y, pillWidth, 108, 54);
  ctx.fill();
  ctx.fillStyle = style.accentInk;
  ctx.fillText(price, center, y + 73, pillWidth - 50);
  y += 108 + 24;

  for (const detail of drawDetails(raffle)) {
    write(detail, { size: 40, min: 28, color: style.ink, weight: 'normal' });
  }
  y += 44;

  if (showBoard) {
    write(`NÚMEROS DISPONIBLES: ${available}`, { size: 36, color: style.accent, spacing: 4 });
    y += 28;
    const columns = 10;
    const cellWidth = inner / columns;
    const cellHeight = 76;
    ctx.textBaseline = 'middle';
    ctx.font = fontFor('bold')(27);
    ctx.lineWidth = 3;
    for (let number = 0; number < raffle.count; number++) {
      const x = margin + (number % columns) * cellWidth + cellWidth / 2;
      const middle = y + Math.floor(number / columns) * cellHeight + cellHeight / 2;
      ctx.beginPath();
      ctx.arc(x, middle, 31, 0, Math.PI * 2);
      if (raffle.tickets[number]) {
        // Taken numbers fade into the background so the available ones stand out.
        ctx.strokeStyle = style.taken;
        ctx.stroke();
        ctx.fillStyle = style.taken;
      } else {
        ctx.fillStyle = style.accent;
        ctx.fill();
        ctx.fillStyle = style.accentInk;
      }
      ctx.fillText(padNumber(number, raffle.count), x, middle + 2);
    }
    ctx.textBaseline = 'alphabetic';
    y += Math.ceil(raffle.count / columns) * cellHeight;
  } else {
    write(`${raffle.count.toLocaleString('es-CO')} números`, { size: 68, color: style.accent });
    write(`${available.toLocaleString('es-CO')} disponibles`, { size: 44, color: style.ink, weight: 'normal' });
  }

  if (raffle.contact) {
    y += 44;
    write('INFORMES Y VENTAS', { size: 28, color: style.accent, spacing: 6 });
    write(raffle.contact, { size: 52, min: 30, color: style.ink });
  }
  y += 24; // room for descenders

  // Story size with the board, feed size without it. Content that is too tall is scaled down to fit.
  canvas.width = width;
  canvas.height = showBoard ? 1920 : 1350;
  const scale = Math.min(1, (canvas.height - 140) / y);
  const out = canvas.getContext('2d');
  const gradient = out.createLinearGradient(0, 0, width, canvas.height);
  style.background.forEach((color, index) => gradient.addColorStop(index / (style.background.length - 1), color));
  out.fillStyle = gradient;
  out.fillRect(0, 0, width, canvas.height);
  decorate(out, style, width, canvas.height);
  out.drawImage(
    scratch, 0, 0, width, y,
    Math.round((width - width * scale) / 2), Math.round((canvas.height - y * scale) / 2), width * scale, y * scale,
  );
}
