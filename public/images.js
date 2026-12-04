// Canvas drawings: receipt and board. Exported images are always light, whatever the app theme.
import { drawDetails, formatMoney, padNumber, statusLabel, summarize } from './raffle.js';

const ACCENT = '#0f766e';
const PENDING = '#b45309';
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
  drawDot(margin + 12, legendY, 10, { paid: true });
  ctx.fillStyle = INK;
  ctx.fillText(`Pagado (${paid})`, margin + 30, legendY);
  drawDot(margin + 172, legendY, 10, { paid: false });
  ctx.fillText(`Pendiente de pago (${pending})`, margin + 190, legendY);
}
