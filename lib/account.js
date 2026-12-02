const bcrypt = require('bcryptjs');
const { randomBytes, createHash } = require('node:crypto');
const { InputError } = require('./quote');
const validate = require('./validation');

const dummyHash = bcrypt.hashSync(randomBytes(24).toString('hex'), 12);
const digest = token => createHash('sha256').update(token).digest();

function emailAddress(value) {
  const email = validate.text(value, 'Email', 254).toLowerCase();
  if (!/^[^\s@,<>"]+@[^\s@,<>"]+\.[^\s@,<>"]+$/.test(email)) throw new InputError('Укажите корректный email.');
  return email;
}

function passwordHash(password) {
  if (typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password) > 72) {
    throw new InputError('Пароль: не менее 8 символов и не более 72 байт.');
  }
  return bcrypt.hash(password, 12);
}

class Account {
  constructor(db, mail = null) { this.db = db; this.mail = mail; }

  async find(userId) {
    const [[user]] = await this.db.execute(`SELECT id, name, email, phone, role,
      email_verified_at IS NOT NULL AS emailVerified, session_version FROM users WHERE id = ?`, [userId]);
    return user;
  }

  async register(input) {
    const name = validate.text(input.name, 'Имя', 80);
    const email = emailAddress(input.email);
    const hash = await passwordHash(input.password);
    let result;
    try {
      [result] = await this.db.execute('INSERT INTO users (name, email, password_hash, email_pending) VALUES (?, ?, ?, ?)',
        [name, email, hash, Boolean(this.mail)]);
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') throw new InputError('Этот email уже зарегистрирован.', 409);
      throw error;
    }
    return { id: result.insertId, pending: Boolean(this.mail), sent: this.mail ? await this.sendLink(email, 'verify') : false };
  }

  async authenticate(input) {
    const email = validate.text(input.email, 'Email', 254).toLowerCase();
    const password = input.password;
    if (typeof password !== 'string' || Buffer.byteLength(password) > 72) throw new InputError('Неверный email или пароль.', 401);
    const [[user]] = await this.db.execute('SELECT id, password_hash, email_pending, session_version FROM users WHERE email = ?', [email]);
    const matches = await bcrypt.compare(password, user?.password_hash || dummyHash);
    if (!user || !matches) throw new InputError('Неверный email или пароль.', 401);
    if (user.email_pending) throw new InputError('Подтвердите адрес по ссылке из письма или запросите новое письмо.', 403);
    return user;
  }

  async sendLink(value, action) {
    if (!this.mail) throw new InputError('Отправка писем сейчас недоступна.', 503);
    const email = emailAddress(value);
    const verify = action === 'verify';
    const token = randomBytes(32).toString('hex');
    const hash = digest(token);
    const seconds = verify ? 86400 : 1800;
    const eligibility = verify ? 'email_verified_at IS NULL' : 'email_verified_at IS NOT NULL AND email_pending = FALSE';
    const [result] = await this.db.execute(`UPDATE users SET mail_token_hash = ?, mail_token_expires_at = DATE_ADD(NOW(), INTERVAL ? SECOND)
      WHERE email = ? AND ${eligibility}
        AND (mail_token_expires_at IS NULL OR mail_token_expires_at <= DATE_ADD(NOW(), INTERVAL ? SECOND))`,
    [hash, seconds, email, seconds - 60]);
    if (!result.affectedRows) return false;
    const link = this.mail.link(action, token);
    const subject = verify ? 'Подтверждение адреса' : 'Восстановление пароля';
    try {
      await this.mail.send(email, `Fragrance — ${subject}`,
        `${subject}. Ссылка действует ${verify ? '24 часа' : '30 минут'}.\n\n${link}\n\nЕсли вы не запрашивали письмо, проигнорируйте его.`);
      return true;
    } catch {
      console.warn('Не удалось отправить письмо аккаунта.');
      await this.db.execute('UPDATE users SET mail_token_hash = NULL, mail_token_expires_at = NULL WHERE email = ? AND mail_token_hash = ?', [email, hash]);
      return false;
    }
  }

  async consumeLink(input, action) {
    if (typeof input.token !== 'string' || !/^[a-f0-9]{64}$/.test(input.token)) throw new InputError('Ссылка недействительна или устарела.');
    const hash = digest(input.token);
    const verify = action === 'verify';
    const valid = `mail_token_hash = ? AND mail_token_expires_at > NOW()
      AND email_verified_at IS ${verify ? '' : 'NOT '}NULL`;
    const [[eligible]] = await this.db.execute(`SELECT id FROM users WHERE ${valid}`, [hash]);
    if (!eligible) throw new InputError('Ссылка недействительна или устарела.');

    const assignments = verify ? 'email_verified_at = NOW(), email_pending = FALSE' : 'password_hash = ?, session_version = session_version + 1';
    const params = verify ? [hash] : [await passwordHash(input.password), hash];
    const [updated] = await this.db.execute(`UPDATE users SET ${assignments},
      mail_token_hash = NULL, mail_token_expires_at = NULL WHERE ${valid}`, params);
    if (!updated.affectedRows) throw new InputError('Ссылка недействительна или устарела.');
  }

  async updateProfile(user, input) {
    const name = validate.text(input.name, 'Имя', 80);
    const phone = input.phone === '' ? '' : validate.phone(input.phone);
    await this.db.execute('UPDATE users SET name = ?, phone = ? WHERE id = ?', [name, phone, user.id]);
    return { ...user, name, phone };
  }
}

module.exports = { Account };
