const bcrypt = require('bcryptjs');
const { randomBytes } = require('node:crypto');
const { InputError } = require('./quote');
const validate = require('./validation');

const dummyHash = bcrypt.hashSync(randomBytes(24).toString('hex'), 12);

class Account {
  constructor(db) { this.db = db; }

  async find(userId) {
    const [[user]] = await this.db.execute('SELECT id, name, email, phone, role FROM users WHERE id = ?', [userId]);
    return user;
  }

  async register(input) {
    const name = validate.text(input.name, 'Имя', 80);
    const email = validate.text(input.email, 'Email', 254).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new InputError('Укажите корректный email.');
    const password = input.password;
    if (typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password) > 72) throw new InputError('Пароль: не менее 8 символов и не более 72 байт.');
    const hash = await bcrypt.hash(password, 12);
    try {
      const [result] = await this.db.execute('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)', [name, email, hash]);
      return result.insertId;
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') throw new InputError('Этот email уже зарегистрирован.', 409);
      throw error;
    }
  }

  async authenticate(input) {
    const email = validate.text(input.email, 'Email', 254).toLowerCase();
    const password = input.password;
    if (typeof password !== 'string' || Buffer.byteLength(password) > 72) throw new InputError('Неверный email или пароль.', 401);
    const [[user]] = await this.db.execute('SELECT id, password_hash FROM users WHERE email = ?', [email]);
    const matches = await bcrypt.compare(password, user?.password_hash || dummyHash);
    if (!user || !matches) throw new InputError('Неверный email или пароль.', 401);
    return user.id;
  }

  async updateProfile(user, input) {
    const name = validate.text(input.name, 'Имя', 80);
    const phone = input.phone === '' ? '' : validate.phone(input.phone);
    await this.db.execute('UPDATE users SET name = ?, phone = ? WHERE id = ?', [name, phone, user.id]);
    return { ...user, name, phone };
  }
}

module.exports = { Account };
