const express = require('express');
const path = require('node:path');
const { createPool } = require('./db/pool');
const { Catalog } = require('./lib/quote');
const { customerRoutes } = require('./routes/customer');
const { createMailer } = require('./lib/mail');

function createApp(pool, options = {}) {
  const app = express();
  const catalog = new Catalog(pool);
  app.disable('x-powered-by');//скрывает заголовок технологического стека
  app.use('/api/admin/exchange', express.json({ limit: '1mb' }));//только для административного маршрута обмена
  app.use(express.json({ limit: '16kb' }));

  for (const file of ['index.html', 'home.css', 'beginners.html', 'beginners.js', 'style.css',
    'account.html', 'account.js', 'client.js', 'account.css', 'admin.html', 'admin.js', 'admin.css', 'admin-reports.js']) {
    app.get(`/${file}`, (req, res) => res.sendFile(path.join(__dirname, file)));
  }
  app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
  app.use('/images', express.static(path.join(__dirname, 'images'), { dotfiles: 'deny', index: false }));
  app.get('/api/atmospheres', async (req, res) => res.json(await catalog.atmospheres()));
  app.get('/api/bottles', async (req, res) => res.json(await catalog.bottles()));
  app.post('/api/quote', async (req, res) => res.json(await catalog.quote(req.body)));
  const mail = options.mail === undefined ? createMailer() : options.mail;
  const customer = customerRoutes(pool, options.sessionSecret || process.env.SESSION_SECRET, mail);
  app.use('/api', (req, res, next) => {
    if (/^\/(auth|cart|orders|profile|admin)(\/|$)/.test(req.path)) return customer(req, res, next);
    next();
  });
  app.use('/api', (req, res) => res.status(404).json({ error: 'Маршрут не найден.' }));
  app.use((error, req, res, next) => {
    const status = error.status || 500; //обработка ошибок
    if (status >= 500) console.error('Ошибка запроса:', error.code || error.name);
    res.status(status).json({ error: status >= 500 ? 'Сервис временно недоступен. Попробуйте позже.'
      : error.type === 'entity.parse.failed' ? 'Некорректный JSON.' : error.type === 'entity.too.large' ? 'Запрос слишком большой.' :
      error.message });
  });
  return app;
}
if (require.main === module) {
  const pool = createPool();
  const server = createApp(pool).listen(Number(process.env.PORT || 3000), '127.0.0.1', () => {
    console.log(`Fragrance: http://localhost:${process.env.PORT || 3000}`);
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => pool.end()));
}
module.exports = { createApp };
