const session = require('express-session');
const { randomBytes, timingSafeEqual } = require('node:crypto');
const { MysqlSessionStore } = require('./session-store');
const { InputError } = require('./quote');

const csrf = () => randomBytes(32).toString('hex');
const invoke = (object, method) => new Promise((resolve, reject) => object[method](error => error ? reject(error) : resolve()));

class UserSession {
  constructor(req, accounts) {
    this.req = req;
    this.accounts = accounts;
  }

  static middleware(db, secret) {
    if (typeof secret !== 'string' || secret.length < 32) throw new Error('SESSION_SECRET must contain at least 32 characters');
    return session({ name: 'fragrance.sid', secret, store: new MysqlSessionStore(db),
      resave: false, saveUninitialized: false,
      cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 24 * 60 * 60 * 1000 },
    });
  }

  async user() {
    if (!this.req.session.userId) return undefined;
    const user = await this.accounts.find(this.req.session.userId);
    if (!user || (this.req.session.version ?? 0) !== user.session_version) return undefined;
    const { session_version, ...publicUser } = user;
    return publicUser;
  }

  token() {
    this.req.session.csrfToken ||= csrf();
    return this.req.session.csrfToken;
  }

  checkCsrf(supplied) {
    const expected = this.req.session.csrfToken;
    if (!expected || !supplied || !/^[a-f0-9]{64}$/.test(supplied) || !timingSafeEqual(Buffer.from(expected), Buffer.from(supplied))) {
      throw new InputError('Сессия устарела. Обновите страницу и повторите действие.', 403);
    }
  }

  async signIn(userId, version = 0) {
    await invoke(this.req.session, 'regenerate');
    this.req.session.userId = userId;
    this.req.session.version = version;
    this.req.session.csrfToken = csrf();
    await invoke(this.req.session, 'save');
  }

  async signOut() {
    await invoke(this.req.session, 'destroy');
  }
}

module.exports = { UserSession };
