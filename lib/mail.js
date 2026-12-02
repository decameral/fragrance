const nodemailer = require('nodemailer');

function createMailer(env = process.env) {
  if (!env.SMTP_HOST) return null;
  const origin = new URL(env.APP_URL || 'http://localhost:3000');
  if (!['https:', 'http:'].includes(origin.protocol) || origin.username || origin.password
      || (env.NODE_ENV === 'production' && origin.protocol !== 'https:')) throw new Error('Проверьте APP_URL.');

  const secure = env.SMTP_SECURE === 'true';
  const port = Number(env.SMTP_PORT || (secure ? 465 : 587));
  const loopback = ['127.0.0.1', 'localhost', '::1'].includes(env.SMTP_HOST);
  if (!env.SMTP_FROM || !Number.isInteger(port) || port < 1 || port > 65535
      || Boolean(env.SMTP_USER) !== Boolean(env.SMTP_PASSWORD)) throw new Error('Проверьте настройки SMTP.');
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST, port, secure,
    requireTLS: !secure && (!loopback || env.NODE_ENV === 'production'),
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
    connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 12000,
    disableFileAccess: true, disableUrlAccess: true,
  });
  return {
    link(action, token) {
      const url = new URL('/account.html', origin);
      url.hash = new URLSearchParams({ action, token }).toString();
      return url.href;
    },
    send(to, subject, body) {
      return transport.sendMail({ from: env.SMTP_FROM, to: { address: to, name: '' }, subject, text: body });
    },
  };
}

async function notifyOrderStatus(pool, mail, orderId, status) {
  if (!mail) return;
  try {
    const [[owner]] = await pool.execute(`SELECT u.email, s.title FROM orders o
      JOIN users u ON u.id = o.user_id JOIN order_statuses s ON s.code = ?
      WHERE o.id = ? AND u.email_verified_at IS NOT NULL`, [status, orderId]);
    if (owner) await mail.send(owner.email, `Fragrance — заказ №${orderId}`,
      `Статус заказа №${orderId} изменён на «${owner.title}». Подробности доступны в личном кабинете Fragrance.`);
  } catch {
    console.warn('Не удалось отправить уведомление о статусе заказа.');
  }
}

module.exports = { createMailer, notifyOrderStatus };
