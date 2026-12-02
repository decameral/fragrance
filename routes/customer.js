const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { Account } = require('../lib/account');
const { UserSession } = require('../lib/user-session');
const { InputError } = require('../lib/quote');
const validate = require('../lib/validation');
const { Cart, Order } = require('../lib/shop');
const { adminRoutes } = require('./admin');
const { OrderStatus } = require('../lib/order-status');

function customerRoutes(pool, secret, mail = null) {
  const sessionMiddleware = UserSession.middleware(pool, secret);
  const router = express.Router();
  const statuses = new OrderStatus(pool);
  const accounts = new Account(pool, mail);
  router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  router.use(sessionMiddleware);
  router.use(async (req, res, next) => {
    const current = new UserSession(req, accounts);
    req.user = await current.user();
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      current.checkCsrf(req.get('X-CSRF-Token'));
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) throw new InputError('Ожидается объект JSON.');
    }
    next();
  });
  router.get('/auth/me', (req, res) => {
    res.json({ user: req.user || null, mailEnabled: Boolean(mail), csrfToken: new UserSession(req, accounts).token() });
  });
  const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Слишком много попыток. Повторите через 15 минут.' } });
  router.post('/auth/register', authLimit, async (req, res) => {
    const account = await accounts.register(req.body);
    if (account.pending) {
      return res.status(201).json({ verificationRequired: true, mailSent: account.sent });
    }
    await new UserSession(req, accounts).signIn(account.id);
    res.status(201).json({ csrfToken: req.session.csrfToken });
  });
  router.post('/auth/login', authLimit, async (req, res) => {
    const user = await accounts.authenticate(req.body);
    await new UserSession(req, accounts).signIn(user.id, user.session_version);
    res.json({ csrfToken: req.session.csrfToken });
  });
  router.post('/auth/logout', async (req, res) => {
    await new UserSession(req, accounts).signOut();
    res.clearCookie('fragrance.sid', { path: '/', httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' });
    res.json({ ok: true });
  });
  const mailLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Слишком много запросов писем. Повторите через 15 минут.' } });
  router.post('/auth/email/resend', mailLimit, async (req, res) => {
    await accounts.sendLink(req.body.email, 'verify');
    res.status(202).json({ ok: true });
  });
  router.post('/auth/password/forgot', mailLimit, async (req, res) => {
    await accounts.sendLink(req.body.email, 'reset');
    res.status(202).json({ ok: true });
  });
  router.post('/auth/email/verify', authLimit, async (req, res) => {
    await accounts.consumeLink(req.body, 'verify');
    res.json({ ok: true });
  });
  router.post('/auth/password/reset', authLimit, async (req, res) => {
    await accounts.consumeLink(req.body, 'reset');
    res.json({ ok: true });
  });
  router.use((req, res, next) => { if (!req.user) throw new InputError('Войдите в аккаунт.', 401); next(); });
  router.use('/admin', adminRoutes(pool, mail));
  router.patch('/profile', async (req, res) => {
    res.json({ user: await accounts.updateProfile(req.user, req.body) });
  });
  router.get('/cart', async (req, res) => res.json(await new Cart(pool, req.user.id).read()));
  router.post('/cart', async (req, res) => res.status(201).json(await new Cart(pool, req.user.id).change('add', req.body)));
  router.patch('/cart/:id', async (req, res) => res.json(await new Cart(pool, req.user.id).change('update', { ...req.body, id: validate.id(req.params.id) })));
  router.delete('/cart/:id', async (req, res) => res.json(await new Cart(pool, req.user.id).change('delete', { id: validate.id(req.params.id) })));
  router.post('/orders', async (req, res) => res.status(201).json(await new Order(pool, req.user.id).checkout(req.body)));
  router.get('/orders', async (req, res) => res.json(await new Order(pool, req.user.id).list()));
  router.get('/orders/:id', async (req, res) => res.json(await new Order(pool, req.user.id).get(validate.id(req.params.id))));
  router.post('/orders/:id/repeat', async (req, res) => res.json(await new Order(pool, req.user.id).repeat(validate.id(req.params.id))));
  router.post('/orders/:id/cancel', async (req, res) => {
    await statuses.change(validate.id(req.params.id), req.user.id, 'customer', 'new', 'cancelled', true);
    res.json({ ok: true });
  });
  return router;
}
module.exports = { customerRoutes };
