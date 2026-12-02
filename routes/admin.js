const express = require('express');
const catalog = require('../lib/catalog');
const { InputError } = require('../lib/quote');
const { id } = require('../lib/validation');
const { OrderManager } = require('../lib/order-manager');
const { Report } = require('../lib/statistics');
const { CatalogExchange } = require('../lib/catalog-exchange');
const { notifyOrderStatus } = require('../lib/mail');

function adminRoutes(pool, mail = null) {
  const router = express.Router();
  const manager = new catalog.CatalogManager(pool);
  const orders = new OrderManager(pool);
  const report = new Report(pool);
  const exchange = new CatalogExchange(pool);
  // Mounted after the shared session, CSRF and authentication middleware.
  router.use((req, res, next) => { if (req.user.role !== 'admin') throw new InputError('Доступно только администратору.', 403); next(); });
  router.get('/images', async (req, res) => res.json({ images: await catalog.images() }));
  router.get('/statistics', async (req, res) => res.json(await report.statistics(req.query)));
  router.get('/report.csv', async (req, res) => {
    res.attachment('fragrance-report.csv').type('text/csv; charset=utf-8').send(await report.download(req.query));
  });
  router.get('/exchange', async (req, res) => res.attachment('fragrance-catalog.json').json(await exchange.export()));
  router.post('/exchange', async (req, res) => res.json(await exchange.import(req.body)));
  router.get('/catalog/:kind', async (req, res) => res.json(await manager.list(req.params.kind, req.query)));
  router.post('/catalog/:kind', async (req, res) => res.status(201).json(await manager.save(req.params.kind, undefined, req.body)));
  router.put('/catalog/:kind/:id', async (req, res) => res.json(await manager.save(req.params.kind, req.params.id, req.body)));
  router.patch('/catalog/:kind/:id/visibility', async (req, res) => {
    await manager.visibility(req.params.kind, req.params.id, req.body.active);
    res.json({ ok: true });
  });
  router.delete('/catalog/:kind/:id', async (req, res) => { await manager.remove(req.params.kind, req.params.id); res.json({ ok: true }); });
  router.get('/atmospheres/:id/accents', async (req, res) => res.json(await manager.selection(req.params.id)));
  router.put('/atmospheres/:id/accents', async (req, res) => { await manager.compatibility(req.params.id, req.body.accentIds); res.json({ ok: true }); });
  router.get('/orders', async (req, res) => res.json(await orders.list(req.query)));
  router.get('/orders/:id', async (req, res) => res.json(await orders.get(id(req.params.id))));
  router.patch('/orders/:id/status', async (req, res) => {
    const orderId = id(req.params.id);
    await orders.change(orderId, req.user.id, req.body);
    await notifyOrderStatus(pool, mail, orderId, req.body.status);
    res.json({ ok: true });
  });
  return router;
}
module.exports = { adminRoutes };
