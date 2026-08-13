const CATEGORIES = {
  business: 'Business',
  van: 'Van',
  first: 'First Class'
};

function categoryLabel(key) {
  return CATEGORIES[key] || key;
}

function categoryKeyboard(prefix) {
  return {
    inline_keyboard: [
      [
        { text: 'Business', callback_data: `${prefix}:business` },
        { text: 'Van', callback_data: `${prefix}:van` },
        { text: 'First Class', callback_data: `${prefix}:first` }
      ]
    ]
  };
}

function randomCode(len = 8) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

// "13.08.2026" -> "2026-08-13" | null
function parseGermanDate(str) {
  const m = String(str).trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (!m) return null;
  const [, dd, mm, yyyy] = m;
  const d = parseInt(dd, 10), mo = parseInt(mm, 10);
  if (d < 1 || d > 31 || mo < 1 || mo > 12) return null;
  return `${yyyy}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function formatGermanDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

// "14:30" -> "14:30" | null
function parseTime(str) {
  const m = String(str).trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = parseInt(m[1], 10), min = parseInt(m[2], 10);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

function pickupTimestamp(order) {
  if (!order.datum || !order.zeit) return null;
  return new Date(`${order.datum}T${order.zeit}:00`).getTime();
}

function googleCalendarLink(order, driver) {
  if (!order.datum || !order.zeit) return null;
  const start = new Date(`${order.datum}T${order.zeit}:00`);
  const end = new Date(start.getTime() + 45 * 60000);
  const pad = n => String(n).padStart(2, '0');
  const fmt = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  const title = `Transfer: ${order.kunde}${order.flug ? ' (' + order.flug + ')' : ''} / ${driver ? driver.name : ''}`;
  const details = [
    driver ? `Fahrer: ${driver.name}${driver.kennzeichen ? ' (' + driver.kennzeichen + ')' : ''}` : '',
    `Kategorie: ${categoryLabel(order.kategorie)}`,
    order.zielort ? `Ziel: ${order.zielort}` : '',
    order.hinweis ? `Hinweis: ${order.hinweis}` : ''
  ].filter(Boolean).join('\n');
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: title,
    dates: `${fmt(start)}/${fmt(end)}`,
    details,
    location: order.abholort || ''
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

module.exports = {
  CATEGORIES, categoryLabel, categoryKeyboard, randomCode,
  parseGermanDate, formatGermanDate, parseTime, pickupTimestamp, googleCalendarLink
};
