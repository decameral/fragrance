const { InputError } = require('./quote');
const { id } = require('./validation');
const { pageNumber } = require('./catalog');
const { Order } = require('./shop');
const { OrderStatus } = require('./order-status');

function date(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) throw new InputError('Некорректная дата.');
  return value;
}

class OrderManager {
  constructor(db) {
    this.db = db;
    this.statuses = new OrderStatus(db);
  }

  async list(query) {
    const page = pageNumber(query.page);
    const where = []; const args = [];
    if (query.number) { where.push('id = ?'); args.push(id(query.number)); }
    if (query.status) {
      if (typeof query.status !== 'string') throw new InputError('Некорректный статус.');
      const [[status]] = await this.db.execute('SELECT code FROM order_statuses WHERE code = ?', [query.status]);
      if (!status) throw new InputError('Некорректный статус.');
      where.push('status = ?'); args.push(query.status);
    }
    if (query.from) { where.push('created_at >= ?'); args.push(date(query.from)); }
    if (query.to) { where.push('created_at < DATE_ADD(?, INTERVAL 1 DAY)'); args.push(date(query.to)); }
    if (query.from && query.to && query.from > query.to) throw new InputError('Начало периода позже окончания.');
    const filter = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [[count]] = await this.db.execute(`SELECT COUNT(*) AS total FROM orders ${filter}`, args);
    const [items] = await this.db.query(`SELECT id, customer_name, status, total_minor, currency, created_at FROM orders ${filter} ORDER BY id DESC LIMIT 25 OFFSET ?`, [...args, (page - 1) * 25]);
    return { items, page, pages: Math.max(1, Math.ceil(count.total / 25)), total: count.total };
  }

  async get(orderId) {
    const [[owner]] = await this.db.execute('SELECT user_id FROM orders WHERE id = ?', [orderId]);
    if (!owner) throw new InputError('Заказ не найден.', 404);
    const order = await new Order(this.db, owner.user_id).get(orderId);
    return { ...order, allowedStatuses: await this.statuses.allowed(order.status, 'admin') };
  }

  async change(orderId, actorId, input) {
    await this.statuses.change(orderId, actorId, 'admin', input.expectedStatus, input.status);
  }
}

module.exports = { OrderManager };
