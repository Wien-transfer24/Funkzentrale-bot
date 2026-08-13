require('dotenv').config();
const TelegramBot = require('node-telegram-bot-api');
const { setup, checkTimeouts, checkReminders } = require('./bot');

if (!process.env.TELEGRAM_BOT_TOKEN) {
  console.error('Fehler: TELEGRAM_BOT_TOKEN fehlt in der .env Datei.');
  process.exit(1);
}
if (!process.env.ADMIN_SETUP_CODE) {
  console.error('Fehler: ADMIN_SETUP_CODE fehlt in der .env Datei.');
  process.exit(1);
}

const bot = new TelegramBot(process.env.TELEGRAM_BOT_TOKEN, { polling: true });

bot.getMe().then(me => {
  console.log(`Funkzentrale-Bot läuft als @${me.username}`);
  setup(bot, me.username);

  // Alle 15 Sekunden prüfen: 1-Minuten-Frist abgelaufen?
  setInterval(() => checkTimeouts(bot), 15 * 1000);

  // Alle 30 Sekunden prüfen: 45-Minuten-Erinnerung fällig?
  setInterval(() => checkReminders(bot), 30 * 1000);
}).catch(err => {
  console.error('Konnte Bot nicht starten – Token prüfen:', err.message);
  process.exit(1);
});

process.on('unhandledRejection', (err) => console.error('Unhandled rejection:', err));
