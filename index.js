const http = require('http');
const TelegramBot = require('node-telegram-bot-api');

const token = process.env.BOT_TOKEN;
if (!token) {
  console.error('Error: กรุณาตั้งค่า BOT_TOKEN ใน Environment Variables ก่อนรันบอท');
  process.exit(1);
}

// เปิด HTTP server เพื่อให้ Web Service บน Render ผ่านการตรวจพอร์ตและไม่ Timed Out
const port = process.env.PORT || 3000;
http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Bot is alive');
}).listen(port, () => {
  console.log(`HTTP keep-alive server listening on port ${port}`);
});

const bot = new TelegramBot(token, { polling: true });

// ตรวจจับลิงก์ (http, https, t.me, www. และโดเมนทั่วไป)
const linkRegex = /(https?:\/\/|t\.me\/|www\.)\S+|\b[a-z0-9-]+(\.[a-z0-9-]+)+\b(\/\S*)?/i;

// ตั้งค่ากฎข้อความซ้ำ: เกิน 5 ครั้ง (เริ่มลบครั้งที่ 6) ภายใน 30 วินาที และลบ/เช็กซ้ำใน 1 นาที
const SPAM_LIMIT = 5;
const SPAM_WINDOW_MS = 30 * 1000;
const AUTO_DELETE_AFTER_MS = 60 * 1000;

const repeatTracker = new Map();
const adminCache = new Map();
const ADMIN_CACHE_TTL_MS = 60 * 1000;

async function isAdminOrOwner(chatId, userId) {
  const cacheKey = `${chatId}:${userId}`;
  const cached = adminCache.get(cacheKey);
  const now = Date.now();

  if (cached && now - cached.timestamp < ADMIN_CACHE_TTL_MS) {
    return cached.isPrivileged;
  }

  try {
    const member = await bot.getChatMember(chatId, userId);
    const isPrivileged = ['creator', 'administrator'].includes(member.status);
    adminCache.set(cacheKey, { isPrivileged, timestamp: now });
    return isPrivileged;
  } catch (err) {
    console.error('ตรวจสอบสิทธิ์สมาชิกไม่สำเร็จ:', err.message);
    return false;
  }
}

async function safeDeleteMessage(chatId, messageId, reason = '') {
  try {
    await bot.deleteMessage(chatId, messageId);
    if (reason) {
      console.log(`[DELETED] chat=${chatId} msg=${messageId} reason=${reason}`);
    }
    return true;
  } catch (err) {
    console.warn(`[DELETE_FAILED] chat=${chatId} msg=${messageId}: ${err.message}`);
    return false;
  }
}

function normalizeText(text) {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

bot.on('message', async (msg) => {
  try {
    if (!msg.chat || !['group', 'supergroup'].includes(msg.chat.type)) return;
    if (!msg.from || msg.from.is_bot) return;

    const chatId = msg.chat.id;
    const userId = msg.from.id;
    const messageId = msg.message_id;

    // 1. เจ้าของกลุ่มและแอดมินผ่านได้ทั้งหมด
    if (await isAdminOrOwner(chatId, userId)) return;

    const rawText = msg.text || msg.caption || '';

    // 2. สมาชิกทั่วไปห้ามส่งลิงก์
    if (rawText && linkRegex.test(rawText)) {
      await safeDeleteMessage(chatId, messageId, 'member_sent_link');
      return;
    }

    // 3. ข้อความซ้ำเกิน 5 รอบ -> ลบทันที และลบ/เช็กซ้ำใน 1 นาที
    if (rawText.trim().length > 0) {
      const now = Date.now();
      const key = `${chatId}:${userId}:${normalizeText(rawText)}`;

      const timestamps = repeatTracker.get(key) || [];
      const recent = timestamps.filter((ts) => now - ts <= SPAM_WINDOW_MS);
      recent.push(now);
      repeatTracker.set(key, recent);

      if (recent.length > SPAM_LIMIT) {
        await safeDeleteMessage(chatId, messageId, 'repeated_message_over_5_times');

        setTimeout(() => {
          safeDeleteMessage(chatId, messageId, '1_minute_cleanup_check');
        }, AUTO_DELETE_AFTER_MS);
      }
    }
  } catch (err) {
    console.error('เกิดข้อผิดพลาดระหว่างประมวลผลข้อความ:', err.message);
  }
});

bot.on('polling_error', (err) => {
  console.error('Polling Error:', err.message);
});

console.log('Telegram Group Guard Bot is running...');
