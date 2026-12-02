const assert = require('node:assert/strict');
const net = require('node:net');
const { once } = require('node:events');
const { randomBytes, randomUUID } = require('node:crypto');
const { createMailer } = require('../lib/mail');
const { createApp } = require('../server');

async function smtpReceiver() {
  const messages = [];
  const server = net.createServer(socket => {
    let buffer = '';
    let body;
    socket.setEncoding('utf8');
    socket.write('220 local.test SMTP\r\n');
    socket.on('data', chunk => {
      buffer += chunk;
      while (buffer.includes('\r\n')) {
        const end = buffer.indexOf('\r\n');
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (body && line === '.') {
          messages.push(body.join('\n'));
          body = undefined;
          socket.write('250 Accepted\r\n');
        } else if (body) body.push(line);
        else if (line === 'DATA') { body = []; socket.write('354 Send message\r\n'); }
        else if (line === 'QUIT') socket.end('221 Closing\r\n');
        else socket.write('250 OK\r\n');
      }
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, messages };
}

function decodeMessage(message) {
  const [headers, ...parts] = message.split('\n\n');
  const body = parts.join('\n\n');
  if (/Content-Transfer-Encoding: base64/i.test(headers)) return Buffer.from(body, 'base64').toString('utf8');
  return Buffer.from(body.replace(/=\n/g, '').replace(/=([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16))), 'latin1').toString('utf8');
}

function client(base) {
  let cookie;
  let csrf;
  return async (url, body, method = body === undefined ? 'GET' : 'POST') => {
    const response = await fetch(base + url, {
      method,
      headers: { ...(cookie ? { Cookie: cookie } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (response.headers.get('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
    const data = await response.json();
    if (data.csrfToken) csrf = data.csrfToken;
    return { status: response.status, data };
  };
}

module.exports = async function testMail(t, pool) {
  const { server: smtp, messages } = await smtpReceiver();
  t.after(() => new Promise(resolve => smtp.close(resolve)));
  const mail = createMailer({ SMTP_HOST: '127.0.0.1', SMTP_PORT: smtp.address().port, SMTP_FROM: 'fragrance@example.test' });
  const server = createApp(pool, { sessionSecret: randomBytes(32).toString('hex'), mail }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = client(base);
  const second = client(base);
  const email = 'mail-scenario@example.test';
  const password = randomBytes(18).toString('hex');
  const next = randomBytes(18).toString('hex');
  const tokenFromMail = action => {
    const href = decodeMessage(messages.at(-1)).match(/http:\/\/localhost:3000\/account\.html#[^\s]+/)[0];
    const params = new URLSearchParams(new URL(href).hash.slice(1));
    assert.equal(params.get('action'), action);
    return params.get('token');
  };
  assert.equal((await call('/api/auth/me')).data.mailEnabled, true);
  const registered = await call('/api/auth/register', { name: 'Покупатель', email, password });
  assert.deepEqual(registered, { status: 201, data: { verificationRequired: true, mailSent: true } });
  assert.equal(messages.length, 1);
  assert.equal((await call('/api/auth/login', { email, password })).status, 403);
  const verify = tokenFromMail('verify');
  const [[saved]] = await pool.execute('SELECT HEX(mail_token_hash) AS hash FROM users WHERE email = ?', [email]);
  assert.notEqual(saved.hash.toLowerCase(), verify);
  assert.equal((await call('/api/auth/email/verify', { token: verify })).status, 200);
  assert.equal((await call('/api/auth/email/verify', { token: verify })).status, 400);
  assert.equal((await call('/api/auth/login', { email, password })).status, 200);
  assert.equal((await call('/api/auth/me')).data.user.emailVerified, 1);
  await second('/api/auth/me');
  assert.equal((await second('/api/auth/login', { email, password })).status, 200);
  const unknown = await call('/api/auth/password/forgot', { email: 'unknown@example.test' });
  assert.deepEqual(await call('/api/auth/password/forgot', { email }), unknown);
  assert.equal(messages.length, 2);
  const reset = tokenFromMail('reset');
  assert.equal((await call('/api/auth/email/verify', { token: reset })).status, 400);
  assert.equal((await call('/api/auth/password/reset', { token: reset, password: 'short' })).status, 400);
  const attempts = await Promise.all([call('/api/auth/password/reset', { token: reset, password: next }),
    second('/api/auth/password/reset', { token: reset, password: next })]);
  assert.deepEqual(attempts.map(result => result.status).sort(), [200, 400]);
  assert.equal((await call('/api/cart')).status, 401);
  assert.equal((await second('/api/cart')).status, 401);
  assert.equal((await call('/api/auth/login', { email, password })).status, 401);
  assert.equal((await call('/api/auth/login', { email, password: next })).status, 200);
  await call('/api/auth/password/forgot', { email });
  const expired = tokenFromMail('reset');
  await pool.execute('UPDATE users SET mail_token_expires_at = DATE_SUB(NOW(), INTERVAL 1 SECOND) WHERE email = ?', [email]);
  assert.equal((await call('/api/auth/password/reset', { token: expired, password })).status, 400);
  assert.equal((await call('/api/cart')).status, 200);

  const cart = await call('/api/cart', { atmosphereId: 'pine_forest', accentId: 'mint', bottleId: 1, name: 'Лес', quantity: 1 });
  assert.equal(cart.status, 201);
  const order = await call('/api/orders', { checkoutKey: randomUUID(), revision: cart.data.revision,
    name: 'Покупатель', phone: '+375 29 000 00 00' });
  assert.equal(order.status, 201);
  const adminEmail = 'mail-admin@example.test';
  const [admin] = await pool.execute(`INSERT INTO users (name, email, password_hash, role)
    SELECT 'Администратор', ?, password_hash, 'admin' FROM users WHERE email = ?`, [adminEmail, email]);
  assert.equal(admin.affectedRows, 1);
  const moderator = client(base);
  await moderator('/api/auth/me');
  assert.equal((await moderator('/api/auth/login', { email: adminEmail, password: next })).status, 200);
  const before = messages.length;
  const statusUrl = `/api/admin/orders/${order.data.id}/status`;
  assert.equal((await moderator(statusUrl, { expectedStatus: 'new', status: 'processing' }, 'PATCH')).status, 200);
  assert.equal(messages.length, before + 1);
  assert.match(messages.at(-1), /To: mail-scenario@example\.test/i);
  assert.match(decodeMessage(messages.at(-1)), /В работе/);
  assert.equal((await moderator(statusUrl, { expectedStatus: 'new', status: 'processing' }, 'PATCH')).status, 409);
  assert.equal(messages.length, before + 1);
};
