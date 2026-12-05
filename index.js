const http = require('http');
const TelegramBot = require('node-telegram-bot-api');

// 1. ตั้งค่า Token และ Port (แนะนำให้ตั้ง BOT_TOKEN ใน Environment Variables ของ Render)
const TOKEN = process.env.BOT_TOKEN || 'ใส่_BOT_TOKEN_ของคุณที่นี่';
const PORT = process.env.PORT || 3000;

// เปิด HTTP Server เล็กๆ เพื่อให้ Render Web Service รันผ่านและไม่หลับง่าย
http
  .createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bot is running');
  })
  .listen(PORT, () => {
    console.log(`Server listening on port ${PORT}`);
  });

// เริ่มต้นบอทด้วย Polling
const bot = new TelegramBot(TOKEN, { polling: true });

// เก็บประวัติเวลาส่งข้อความสั้นๆ เพื่อเช็กสแปม { userId: [timestamps] }
const spamTracker = new Map();
const SPAM_LIMIT = 5;       // จำนวนข้อความ
const SPAM_WINDOW_MS = 5000; // ภายในกี่มิลลิวินาที (5 วิ)

// 2. ต้อนรับสมาชิกใหม่เมื่อเข้ากลุ่ม
bot.on('new_chat_members', (msg) => {
  const chatId = msg.chat.id;
  msg.new_chat_members.forEach((member) => {
    if (member.is_bot) return;
    const name = member.first_name || 'สมาชิกใหม่';
    bot.sendMessage(
      chatId,
      `ยินดีต้อนรับคุณ ${name} เข้าสู่กลุ่มครับ 🎉 รบกวนอ่านกติกาและปฏิบัติตามความเรียบร้อยของกลุ่มด้วยนะครับ`
    );
  });
});

// 3. จัดการข้อความทั้งหมด (แยกแชทส่วนตัว vs แชทกลุ่ม)
bot.on('message', async (msg) => {
  const chatId = msg.chat.id;
  const chatType = msg.chat.type;
  const senderName = msg.from?.first_name || 'สมาชิก';
  const userId = msg.from?.id;
  const text = msg.text || '';

  // --- แชทส่วนตัว: ตอบกลับอัตโนมัติแล้วจบ ไม่ไปรันกฎกลุ่ม ---
  if (chatType === 'private') {
    const replyText =
      `สวัสดีครับคุณ ${senderName} 🤖\n` +
      `ผมใช้สำหรับดูแลความเรียบร้อยในกลุ่มเท่านั้น ไม่สามารถพูดคุยหรือตอบคำถามในแชทส่วนตัวได้ครับ\n` +
      `หากมีข้อสงสัยหรือต้องการติดต่อแอดมิน สามารถพิมพ์สอบถามในกลุ่มได้เลยครับ`;

    await bot.sendMessage(chatId, replyText);
    return;
  }

  // --- แชทกลุ่ม ('group' หรือ 'supergroup') ---
  if (chatType !== 'group' && chatType !== 'supergroup') return;

  // เช็กสแปมเบื้องต้น (ส่งถี่เกินกำหนด)
  if (userId) {
    const now = Date.now();
    const history = (spamTracker.get(userId) || []).filter((t) => now - t < SPAM_WINDOW_MS);
    history.push(now);
    spamTracker.set(userId, history);

    if (history.length > SPAM_LIMIT) {
      try {
        await bot.deleteMessage(chatId, msg.message_id);
        await bot.sendMessage(chatId, `⚠️ คุณ ${senderName} ส่งข้อความถี่เกินไปครับ กรุณาเว้นระยะด้วย`);
      } catch (err) {
        // บอทอาจไม่มีสิทธิ์ลบข้อความหากยังไม่ได้ตั้งเป็น Admin
      }
      return;
    }
  }

  // เช็กลิงก์ (ตัวอย่างกรอง http / https / t.me)
  const hasLink = /(https?:\/\/|t\.me\/|www\.)/i.test(text);
  if (hasLink) {
    try {
      await bot.deleteMessage(chatId, msg.message_id);
      await bot.sendMessage(chatId, `🚫 ไม่อนุญาตให้ส่งลิงก์ในกลุ่มนะครับคุณ ${senderName}`);
    } catch (err) {
      // จัดการกรณีไม่มีสิทธิ์ลบข้อความ
    }
    return;
  }

  // ตอบกลับเมื่อมีการแท็กบอท (เปลี่ยน @ชื่อบอทให้ตรงกับบอทจริง)
  const botInfo = await bot.getMe();
  const botUsername = botInfo.username ? `@${botInfo.username.toLowerCase()}` : '';
  if (botUsername && text.toLowerCase().includes(botUsername)) {
    await bot.sendMessage(
      chatId,
      `สวัสดีครับคุณ ${senderName} 👋 ผมคอยช่วยดูแลเรื่องสแปม ลิงก์ และต้อนรับสมาชิกใหม่ในกลุ่มครับ หากต้องการความช่วยเหลือแจ้งแอดมินได้เลยครับ`
    );
  }
});
