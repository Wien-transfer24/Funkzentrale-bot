const db = require('./db');
const {
  categoryLabel, categoryKeyboard, randomCode,
  parseGermanDate, formatGermanDate, parseTime, googleCalendarLink
} = require('./helpers');

const OFFER_TIMEOUT_MS = 60 * 1000;      // 1 Minute
const REMINDER_MS = 45 * 60 * 1000;      // 45 Minuten

// In-memory Gesprächszustand pro Chat (nur der/die Disponent/in nutzt das)
const convState = new Map();

function isAdmin(chatId) {
  const row = db.prepare(`SELECT value FROM settings WHERE key='admin_chat_id'`).get();
  return row && Number(row.value) === Number(chatId);
}

function setup(bot, botUsername) {

  /* ---------------- /start (auch für Fahrer-Verknüpfung) ---------------- */
  bot.onText(/\/start(?:\s+(.+))?/, (msg, match) => {
    const chatId = msg.chat.id;
    const payload = match[1];

    if (payload) {
      const driver = db.prepare(`SELECT * FROM drivers WHERE invite_code = ?`).get(payload);
      if (driver) {
        db.prepare(`UPDATE drivers SET chat_id=?, linked=1 WHERE id=?`).run(chatId, driver.id);
        bot.sendMessage(chatId,
          `Willkommen, ${driver.name}! ✅\n\nDu bist jetzt für Aufträge der Kategorie *${categoryLabel(driver.kategorie)}* registriert. Sobald ein passender Auftrag reinkommt, bekommst du hier eine Nachricht mit Annehmen/Ablehnen-Buttons.`,
          { parse_mode: 'Markdown' });
        return;
      }
    }
    bot.sendMessage(chatId,
      `Willkommen bei der Funkzentrale.\n\nBist du Fahrer/in? Dann brauchst du den persönlichen Link, den dir dein Disponent per WhatsApp schickt.\n\nBist du der/die Disponent/in? Dann melde dich mit /admin DEIN_CODE an.`);
  });

  /* ---------------- Admin-Anmeldung ---------------- */
  bot.onText(/\/admin(?:\s+(.+))?/, (msg, match) => {
    const chatId = msg.chat.id;
    const code = (match[1] || '').trim();
    if (code && code === process.env.ADMIN_SETUP_CODE) {
      db.prepare(`INSERT INTO settings (key, value) VALUES ('admin_chat_id', ?)
                  ON CONFLICT(key) DO UPDATE SET value=excluded.value`).run(String(chatId));
      bot.sendMessage(chatId, 'Als Disponent/in angemeldet ✅\n\nBefehle:\n/neuerauftrag – Auftrag anlegen\n/fahrer_hinzufuegen – Fahrer anlegen\n/fahrerliste – Fahrer anzeigen\n/auftraege – offene & vergebene Aufträge\n/abbrechen – laufenden Vorgang abbrechen');
    } else {
      bot.sendMessage(chatId, 'Falscher Code.');
    }
  });

  bot.onText(/\/abbrechen/, (msg) => {
    convState.delete(msg.chat.id);
    bot.sendMessage(msg.chat.id, 'Abgebrochen.');
  });

  /* ---------------- Fahrer hinzufügen ---------------- */
  bot.onText(/\/fahrer_hinzufuegen/, (msg) => {
    const chatId = msg.chat.id;
    if (!isAdmin(chatId)) return;
    convState.set(chatId, { flow: 'add_driver', step: 'name', data: {} });
    bot.sendMessage(chatId, 'Name des Fahrers?');
  });

  bot.onText(/\/fahrerliste/, (msg) => {
    const chatId = msg.chat.id;
    if (!isAdmin(chatId)) return;
    const drivers = db.prepare(`SELECT * FROM drivers ORDER BY kategorie, name`).all();
    if (!drivers.length) { bot.sendMessage(chatId, 'Noch keine Fahrer angelegt.'); return; }
    const lines = drivers.map(d =>
      `${d.linked ? '🟢' : '⚪'} ${d.name} – ${categoryLabel(d.kategorie)}${d.kennzeichen ? ' – ' + d.kennzeichen : ''}${!d.linked ? '  (wartet auf Verknüpfung)' : ''}`
    );
    bot.sendMessage(chatId, lines.join('\n'));
  });

  bot.onText(/\/auftraege/, (msg) => {
    const chatId = msg.chat.id;
    if (!isAdmin(chatId)) return;
    const orders = db.prepare(`SELECT * FROM orders WHERE status IN ('offen','vergeben') ORDER BY created_at DESC`).all();
    if (!orders.length) { bot.sendMessage(chatId, 'Keine offenen oder vergebenen Aufträge.'); return; }
    const lines = orders.map(o => {
      const driver = o.assigned_driver_id ? db.prepare(`SELECT * FROM drivers WHERE id=?`).get(o.assigned_driver_id) : null;
      const zeitStr = o.datum ? `${formatGermanDate(o.datum)} ${o.zeit || ''}` : '–';
      return `#${o.id} ${o.kunde} (${categoryLabel(o.kategorie)}) – ${o.status}${driver ? ' – ' + driver.name : ''} – ${zeitStr}`;
    });
    bot.sendMessage(chatId, lines.join('\n'));
  });

  /* ---------------- Neuer Auftrag ---------------- */
  bot.onText(/\/neuerauftrag/, (msg) => {
    const chatId = msg.chat.id;
    if (!isAdmin(chatId)) return;
    convState.set(chatId, { flow: 'new_order', step: 'kunde', data: {} });
    bot.sendMessage(chatId, 'Kunde / Bezeichnung?');
  });

  /* ---------------- Freitext-Antworten im laufenden Gespräch ---------------- */
  bot.on('message', (msg) => {
    if (!msg.text || msg.text.startsWith('/')) return;
    const chatId = msg.chat.id;
    const state = convState.get(chatId);
    if (!state || !isAdmin(chatId)) return;

    if (state.flow === 'add_driver') handleAddDriverStep(bot, botUsername, chatId, state, msg.text);
    else if (state.flow === 'new_order') handleNewOrderStep(bot, chatId, state, msg.text);
  });

  /* ---------------- Buttons ---------------- */
  bot.on('callback_query', (query) => {
    const data = query.data || '';
    const chatId = query.message.chat.id;

    if (data.startsWith('newcat:')) return handleNewOrderCategory(bot, chatId, query, data.split(':')[1]);
    if (data.startsWith('drvcat:')) return handleAddDriverCategory(bot, chatId, query, data.split(':')[1]);
    if (data.startsWith('acc:')) return handleAccept(bot, query, data);
    if (data.startsWith('dec:')) return handleDecline(bot, query, data);
    if (data.startsWith('cancelacc:')) return handleCancelAfterAccept(bot, query, data);
    if (data.startsWith('resend:')) return handleResend(bot, query, data, false);
    if (data.startsWith('resendall:')) return handleResend(bot, query, data, true);
    if (data.startsWith('enr:')) return handleEnRoute(bot, query, data);
  });
}

/* ==================== Fahrer anlegen: Ablauf ==================== */
function handleAddDriverStep(bot, botUsername, chatId, state, text) {
  if (state.step === 'name') {
    state.data.name = text.trim();
    state.step = 'kategorie';
    bot.sendMessage(chatId, 'Kategorie?', { reply_markup: categoryKeyboard('drvcat') });
  } else if (state.step === 'kennzeichen') {
    state.data.kennzeichen = text.trim() === '/ohne' ? '' : text.trim();
    const code = randomCode();
    db.prepare(`INSERT INTO drivers (name, kategorie, kennzeichen, invite_code, linked, created_at)
                VALUES (?,?,?,?,0,?)`)
      .run(state.data.name, state.data.kategorie, state.data.kennzeichen, code, Date.now());
    convState.delete(chatId);
    const link = `https://t.me/${botUsername}?start=${code}`;
    bot.sendMessage(chatId,
      `Fahrer "${state.data.name}" angelegt ✅\n\nSchick ihm/ihr diesen persönlichen Link (z. B. per WhatsApp), damit er/sie im Bot registriert wird:\n${link}`);
  }
}

function handleAddDriverCategory(bot, botUsername, chatId, query, kategorie) {
  const state = convState.get(chatId);
  if (!state || state.flow !== 'add_driver') return;
  state.data.kategorie = kategorie;
  state.step = 'kennzeichen';
  bot.answerCallbackQuery(query.id);
  bot.sendMessage(chatId, `Kategorie: ${categoryLabel(kategorie)}. Fahrzeugkennzeichen? (oder /ohne)`);
}

/* ==================== Neuer Auftrag: Ablauf ==================== */
function handleNewOrderStep(bot, chatId, state, text) {
  const d = state.data;
  if (state.step === 'kunde') {
    d.kunde = text.trim();
    state.step = 'kategorie';
    bot.sendMessage(chatId, 'Kategorie?', { reply_markup: categoryKeyboard('newcat') });
  } else if (state.step === 'datum') {
    if (text.trim() === '/ohne') { d.datum = null; state.step = 'abholort'; bot.sendMessage(chatId, 'Abholort?'); return; }
    const iso = parseGermanDate(text);
    if (!iso) { bot.sendMessage(chatId, 'Bitte im Format TT.MM.JJJJ (z. B. 13.08.2026) oder /ohne.'); return; }
    d.datum = iso;
    state.step = 'zeit';
    bot.sendMessage(chatId, 'Uhrzeit? (Format HH:MM)');
  } else if (state.step === 'zeit') {
    const t = parseTime(text);
    if (!t) { bot.sendMessage(chatId, 'Bitte im Format HH:MM (z. B. 14:30).'); return; }
    d.zeit = t;
    state.step = 'abholort';
    bot.sendMessage(chatId, 'Abholort?');
  } else if (state.step === 'abholort') {
    d.abholort = text.trim();
    state.step = 'zielort';
    bot.sendMessage(chatId, 'Zielort? (oder /ohne)');
  } else if (state.step === 'zielort') {
    d.zielort = text.trim() === '/ohne' ? '' : text.trim();
    state.step = 'flug';
    bot.sendMessage(chatId, 'Flugnummer? (oder /ohne)');
  } else if (state.step === 'flug') {
    d.flug = text.trim() === '/ohne' ? '' : text.trim();
    state.step = 'hinweis';
    bot.sendMessage(chatId, 'Hinweis? (oder /ohne)');
  } else if (state.step === 'hinweis') {
    d.hinweis = text.trim() === '/ohne' ? '' : text.trim();
    createAndBroadcastOrder(bot, chatId, d);
    convState.delete(chatId);
  }
}

function handleNewOrderCategory(bot, chatId, query, kategorie) {
  const state = convState.get(chatId);
  if (!state || state.flow !== 'new_order') return;
  state.data.kategorie = kategorie;
  state.step = 'datum';
  bot.answerCallbackQuery(query.id);
  bot.sendMessage(chatId, `Kategorie: ${categoryLabel(kategorie)}. Datum? (Format TT.MM.JJJJ, oder /ohne)`);
}

function createAndBroadcastOrder(bot, adminChatId, d) {
  const info = db.prepare(`INSERT INTO orders
    (kunde, kategorie, datum, zeit, abholort, zielort, flug, hinweis, status, created_at)
    VALUES (?,?,?,?,?,?,?,?, 'offen', ?)`)
    .run(d.kunde, d.kategorie, d.datum, d.zeit, d.abholort, d.zielort, d.flug, d.hinweis, Date.now());
  const orderId = info.lastInsertRowid;
  bot.sendMessage(adminChatId, `Auftrag #${orderId} angelegt. Wird an passende Fahrer gesendet…`);
  broadcastOrder(bot, orderId);
}

/* ==================== Broadcast an passende Fahrer ==================== */
function broadcastOrder(bot, orderId) {
  const order = db.prepare(`SELECT * FROM orders WHERE id=?`).get(orderId);
  if (!order || order.status !== 'offen') return;

  const drivers = db.prepare(`
    SELECT d.* FROM drivers d
    WHERE d.kategorie = ? AND d.linked = 1
      AND d.id NOT IN (
        SELECT driver_id FROM responses WHERE order_id = ? AND status = 'storniert'
      )
  `).all(order.kategorie, orderId);

  if (!drivers.length) {
    const adminChatId = getAdminChatId();
    if (adminChatId) {
      bot.sendMessage(adminChatId,
        `⚠️ Auftrag #${orderId} (${order.kunde}): kein verknüpfter Fahrer der Kategorie ${categoryLabel(order.kategorie)} verfügbar.`);
    }
    return;
  }

  const dateStr = order.datum ? formatGermanDate(order.datum) : '';
  const text = `🚕 *Neuer Auftrag* (${categoryLabel(order.kategorie)})\n\n` +
    `Kunde: ${order.kunde}\n` +
    `Abholung: ${order.abholort}${order.zeit ? ' um ' + order.zeit : ''}${dateStr ? ' (' + dateStr + ')' : ''}\n` +
    (order.zielort ? `Ziel: ${order.zielort}\n` : '') +
    (order.flug ? `Flug: ${order.flug}\n` : '') +
    (order.hinweis ? `Hinweis: ${order.hinweis}\n` : '') +
    `\nDu hast 1 Minute Zeit zu antworten.`;

  const keyboardFor = (driverId) => ({
    inline_keyboard: [[
      { text: '✅ Annehmen', callback_data: `acc:${orderId}:${driverId}` },
      { text: '❌ Ablehnen', callback_data: `dec:${orderId}:${driverId}` }
    ]]
  });

  drivers.forEach(driver => {
    db.prepare(`INSERT INTO responses (order_id, driver_id, status, requested_at, responded_at)
                VALUES (?,?, 'angefragt', ?, NULL)
                ON CONFLICT(order_id, driver_id) DO UPDATE SET status='angefragt', requested_at=excluded.requested_at, responded_at=NULL`)
      .run(orderId, driver.id, Date.now());

    bot.sendMessage(driver.chat_id, text, { parse_mode: 'Markdown', reply_markup: keyboardFor(driver.id) })
      .then(sentMsg => {
        db.prepare(`INSERT INTO broadcast_messages (order_id, driver_id, chat_id, message_id)
                    VALUES (?,?,?,?)
                    ON CONFLICT(order_id, driver_id) DO UPDATE SET chat_id=excluded.chat_id, message_id=excluded.message_id`)
          .run(orderId, driver.id, driver.chat_id, sentMsg.message_id);
      })
      .catch(() => { /* Fahrer hat Bot evtl. blockiert */ });
  });

  db.prepare(`UPDATE orders SET broadcast_at=?, timeout_notified=0 WHERE id=?`).run(Date.now(), orderId);
}

/* ==================== Annehmen ==================== */
function handleAccept(bot, query, data) {
  const [, orderIdStr, driverIdStr] = data.split(':');
  const orderId = Number(orderIdStr), driverId = Number(driverIdStr);
  const order = db.prepare(`SELECT * FROM orders WHERE id=?`).get(orderId);

  if (!order || order.status !== 'offen') {
    bot.answerCallbackQuery(query.id, { text: 'Dieser Auftrag ist nicht mehr verfügbar.' });
    safeEdit(bot, query, 'Auftrag bereits vergeben oder storniert.');
    return;
  }

  db.prepare(`UPDATE orders SET status='vergeben', assigned_driver_id=? WHERE id=?`).run(driverId, orderId);
  db.prepare(`UPDATE responses SET status='zugesagt', responded_at=? WHERE order_id=? AND driver_id=?`)
    .run(Date.now(), orderId, driverId);

  const driver = db.prepare(`SELECT * FROM drivers WHERE id=?`).get(driverId);
  bot.answerCallbackQuery(query.id, { text: 'Auftrag angenommen ✅' });
  bot.editMessageText(`✅ Angenommen: ${order.kunde}\n\nDu bekommst 45 Minuten vor Abholung eine Bestätigungsanfrage.`, {
    chat_id: query.message.chat.id,
    message_id: query.message.message_id,
    reply_markup: { inline_keyboard: [[{ text: '🔴 Auftrag zurückziehen', callback_data: `cancelacc:${orderId}:${driverId}` }]] }
  }).catch(() => {});

  notifyOthersOrderTaken(bot, orderId, driverId);

  const adminChatId = getAdminChatId();
  if (adminChatId) {
    const calLink = googleCalendarLink(order, driver);
    let msg = `✅ Auftrag #${orderId} (${order.kunde}) wurde angenommen von *${driver.name}*${driver.kennzeichen ? ' (' + driver.kennzeichen + ')' : ''}.`;
    bot.sendMessage(adminChatId, msg, {
      parse_mode: 'Markdown',
      reply_markup: calLink ? { inline_keyboard: [[{ text: '📅 Zum Kalender hinzufügen', url: calLink }]] } : undefined
    });
  }
}

function notifyOthersOrderTaken(bot, orderId, winningDriverId) {
  const rows = db.prepare(`SELECT * FROM broadcast_messages WHERE order_id=? AND driver_id != ?`).all(orderId, winningDriverId);
  rows.forEach(row => {
    bot.editMessageText('Dieser Auftrag wurde bereits von einem anderen Fahrer übernommen.', {
      chat_id: row.chat_id, message_id: row.message_id
    }).catch(() => {});
  });
}

/* ==================== Ablehnen ==================== */
function handleDecline(bot, query, data) {
  const [, orderIdStr, driverIdStr] = data.split(':');
  const orderId = Number(orderIdStr), driverId = Number(driverIdStr);
  db.prepare(`UPDATE responses SET status='abgesagt', responded_at=? WHERE order_id=? AND driver_id=?`)
    .run(Date.now(), orderId, driverId);
  bot.answerCallbackQuery(query.id, { text: 'Danke für die Rückmeldung.' });
  safeEdit(bot, query, 'Abgesagt.');
}

/* ==================== Nach Zusage doch zurückziehen ==================== */
function handleCancelAfterAccept(bot, query, data) {
  const [, orderIdStr, driverIdStr] = data.split(':');
  const orderId = Number(orderIdStr), driverId = Number(driverIdStr);
  const order = db.prepare(`SELECT * FROM orders WHERE id=?`).get(orderId);

  if (!order || order.assigned_driver_id !== driverId) {
    bot.answerCallbackQuery(query.id, { text: 'Nicht mehr gültig.' });
    return;
  }

  db.prepare(`UPDATE orders SET status='offen', assigned_driver_id=NULL, en_route_confirmed=0, reminder_sent=0, timeout_notified=0 WHERE id=?`).run(orderId);
  db.prepare(`UPDATE responses SET status='storniert', responded_at=? WHERE order_id=? AND driver_id=?`)
    .run(Date.now(), orderId, driverId);

  bot.answerCallbackQuery(query.id, { text: 'Zurückgezogen.' });
  safeEdit(bot, query, 'Du hast den Auftrag zurückgezogen. Er wurde nicht mehr an dich geschickt.');

  const driver = db.prepare(`SELECT * FROM drivers WHERE id=?`).get(driverId);
  const adminChatId = getAdminChatId();
  if (adminChatId) {
    bot.sendMessage(adminChatId,
      `⚠️ ${driver.name} hat Auftrag #${orderId} (${order.kunde}) nach Zusage zurückgezogen. Wird erneut an andere Fahrer der Kategorie ${categoryLabel(order.kategorie)} gesendet.`);
  }
  broadcastOrder(bot, orderId);
}

/* ==================== Manuelles erneutes Senden (nach Timeout) ==================== */
function handleResend(bot, query, data, allCategories) {
  const orderId = Number(data.split(':')[1]);
  bot.answerCallbackQuery(query.id, { text: 'Wird gesendet…' });
  if (allCategories) {
    db.prepare(`UPDATE orders SET kategorie=kategorie WHERE id=?`).run(orderId); // no-op, placeholder for clarity
    broadcastToAllCategories(bot, orderId);
  } else {
    broadcastOrder(bot, orderId);
  }
}

function broadcastToAllCategories(bot, orderId) {
  const order = db.prepare(`SELECT * FROM orders WHERE id=?`).get(orderId);
  if (!order || order.status !== 'offen') return;
  const drivers = db.prepare(`
    SELECT d.* FROM drivers d
    WHERE d.linked = 1
      AND d.id NOT IN (SELECT driver_id FROM responses WHERE order_id = ? AND status = 'storniert')
  `).all(orderId);
  // Temporär wie broadcastOrder, aber ohne Kategorie-Filter:
  const dateStr = order.datum ? formatGermanDate(order.datum) : '';
  const text = `🚕 *Auftrag außerhalb deiner Kategorie – bitte prüfen* (${categoryLabel(order.kategorie)})\n\n` +
    `Kunde: ${order.kunde}\nAbholung: ${order.abholort}${order.zeit ? ' um ' + order.zeit : ''}${dateStr ? ' (' + dateStr + ')' : ''}\n` +
    (order.zielort ? `Ziel: ${order.zielort}\n` : '') + `\nDu hast 1 Minute Zeit zu antworten.`;
  const keyboardFor = (driverId) => ({
    inline_keyboard: [[
      { text: '✅ Annehmen', callback_data: `acc:${orderId}:${driverId}` },
      { text: '❌ Ablehnen', callback_data: `dec:${orderId}:${driverId}` }
    ]]
  });
  drivers.forEach(driver => {
    db.prepare(`INSERT INTO responses (order_id, driver_id, status, requested_at, responded_at)
                VALUES (?,?, 'angefragt', ?, NULL)
                ON CONFLICT(order_id, driver_id) DO UPDATE SET status='angefragt', requested_at=excluded.requested_at, responded_at=NULL`)
      .run(orderId, driver.id, Date.now());
    bot.sendMessage(driver.chat_id, text, { parse_mode: 'Markdown', reply_markup: keyboardFor(driver.id) })
      .then(sentMsg => {
        db.prepare(`INSERT INTO broadcast_messages (order_id, driver_id, chat_id, message_id)
                    VALUES (?,?,?,?)
                    ON CONFLICT(order_id, driver_id) DO UPDATE SET chat_id=excluded.chat_id, message_id=excluded.message_id`)
          .run(orderId, driver.id, driver.chat_id, sentMsg.message_id);
      }).catch(() => {});
  });
  db.prepare(`UPDATE orders SET broadcast_at=?, timeout_notified=0 WHERE id=?`).run(Date.now(), orderId);
}

/* ==================== 45-Minuten Unterwegs-Bestätigung ==================== */
function handleEnRoute(bot, query, data) {
  const [, orderIdStr, answer] = data.split(':');
  const orderId = Number(orderIdStr);
  const order = db.prepare(`SELECT * FROM orders WHERE id=?`).get(orderId);
  if (!order) { bot.answerCallbackQuery(query.id); return; }

  if (answer === 'ja') {
    db.prepare(`UPDATE orders SET en_route_confirmed=1, en_route_confirmed_at=? WHERE id=?`).run(Date.now(), orderId);
    bot.answerCallbackQuery(query.id, { text: 'Danke, bestätigt!' });
    safeEdit(bot, query, '✅ Unterwegs – bestätigt.');
    const adminChatId = getAdminChatId();
    if (adminChatId) bot.sendMessage(adminChatId, `🚗 Fahrer ist bestätigt unterwegs zu Auftrag #${orderId} (${order.kunde}).`);
  } else {
    bot.answerCallbackQuery(query.id, { text: 'Danke für die Info.' });
    safeEdit(bot, query, '❗ Nicht unterwegs – bitte Rücksprache.');
    const adminChatId = getAdminChatId();
    if (adminChatId) bot.sendMessage(adminChatId, `❗ Fahrer hat für Auftrag #${orderId} (${order.kunde}) "nein" auf die Unterwegs-Frage geantwortet – bitte dringend Rücksprache halten!`);
  }
}

/* ==================== Hintergrund-Prüfungen (aus index.js aufgerufen) ==================== */
function checkTimeouts(bot) {
  const now = Date.now();
  const stuck = db.prepare(`
    SELECT * FROM orders WHERE status='offen' AND broadcast_at IS NOT NULL
      AND timeout_notified=0 AND (? - broadcast_at) >= ?
  `).all(now, OFFER_TIMEOUT_MS);

  stuck.forEach(order => {
    db.prepare(`UPDATE orders SET timeout_notified=1 WHERE id=?`).run(order.id);
    const adminChatId = getAdminChatId();
    if (!adminChatId) return;
    bot.sendMessage(adminChatId,
      `⏱ Kein Fahrer hat Auftrag #${order.id} (${order.kunde}, ${categoryLabel(order.kategorie)}) innerhalb 1 Minute angenommen.`,
      {
        reply_markup: {
          inline_keyboard: [
            [{ text: '🔁 Nochmal an gleiche Kategorie senden', callback_data: `resend:${order.id}` }],
            [{ text: '📢 An alle Kategorien senden', callback_data: `resendall:${order.id}` }]
          ]
        }
      });
  });
}

function checkReminders(bot) {
  const now = Date.now();
  const due = db.prepare(`
    SELECT * FROM orders WHERE status='vergeben' AND en_route_confirmed=0 AND reminder_sent=0
      AND datum IS NOT NULL AND zeit IS NOT NULL
  `).all();

  due.forEach(order => {
    const pickup = new Date(`${order.datum}T${order.zeit}:00`).getTime();
    if (now >= pickup - REMINDER_MS) {
      const driver = db.prepare(`SELECT * FROM drivers WHERE id=?`).get(order.assigned_driver_id);
      if (!driver) return;
      db.prepare(`UPDATE orders SET reminder_sent=1 WHERE id=?`).run(order.id);
      bot.sendMessage(driver.chat_id,
        `⏰ Bist du auf dem Weg zur Abholung von ${order.kunde} um ${order.zeit} (${order.abholort})?`,
        {
          reply_markup: {
            inline_keyboard: [[
              { text: '✅ Ja, unterwegs', callback_data: `enr:${order.id}:ja` },
              { text: '❌ Nein', callback_data: `enr:${order.id}:nein` }
            ]]
          }
        }).catch(() => {});
      const adminChatId = getAdminChatId();
      if (adminChatId) bot.sendMessage(adminChatId, `📨 45-Minuten-Erinnerung an ${driver.name} für Auftrag #${order.id} (${order.kunde}) gesendet.`);
    }
  });
}

/* ==================== Utils ==================== */
function getAdminChatId() {
  const row = db.prepare(`SELECT value FROM settings WHERE key='admin_chat_id'`).get();
  return row ? Number(row.value) : null;
}

function safeEdit(bot, query, text) {
  bot.editMessageText(text, { chat_id: query.message.chat.id, message_id: query.message.message_id }).catch(() => {});
}

module.exports = { setup, checkTimeouts, checkReminders };
