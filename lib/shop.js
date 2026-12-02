const { createHash } = require('node:crypto');
const { Catalog, InputError } = require('./quote');
const { OrderStatus } = require('./order-status');
const validate = require('./validation');

async function transaction(pool, userId, action) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    // Serialize this user's basket changes and checkout, including two tabs.
    await connection.execute('SELECT id FROM users WHERE id = ? FOR UPDATE', [userId]);

    const result = await action(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally { connection.release(); }
}
class Cart {
  constructor(db, userId) {
    this.db = db;
    this.userId = userId;
    this.catalog = new Catalog(db);
  }

  async read(lock = false) {
    const [rows] = await this.db.execute('SELECT * FROM cart_items WHERE user_id = ? ORDER BY id' + (lock ? ' FOR UPDATE' : ''), [this.userId]);
    const items = [];
    for (const row of rows) {
      const item = { id: row.id, name: row.perfume_name, quantity: row.quantity,
        atmosphereId: row.atmosphere_id, accentId: row.accent_id, bottleId: row.bottle_id };
      try { item.quote = await this.catalog.quote(item, lock); }
      catch (error) { if (!(error instanceof InputError)) throw error; item.error = error.message; }
      items.push(item);
    }
    const totalMinor = items.reduce((sum, item) => sum + (item.quote?.totalMinor || 0) * item.quantity, 0);
    if (!Number.isSafeInteger(totalMinor)) throw new InputError('Сумма корзины превышает допустимую.', 422);
    const revision = createHash('sha256').update(JSON.stringify(items)).digest('hex');
    return { items, totalMinor, currency: 'BYN', revision, canCheckout: items.length > 0 && items.every(item => item.quote) };
  }

  async change(action, input) {
    return transaction(this.db, this.userId, async db => {
      const current = new Cart(db, this.userId);
      if (action === 'add') {
        const name = validate.text(input.name, 'Название аромата', 80);
        const quantity = validate.quantity(input.quantity ?? 1);
        await current.catalog.quote(input, true);
        const [[count]] = await db.execute('SELECT COUNT(*) AS n FROM cart_items WHERE user_id = ?', [this.userId]);
        if (count.n >= 20) throw new InputError('В корзине может быть не более 20 композиций.', 422);
        await db.execute('INSERT INTO cart_items (user_id, atmosphere_id, accent_id, bottle_id, perfume_name, quantity) VALUES (?, ?, ?, ?, ?, ?)',
          [this.userId, input.atmosphereId, input.accentId, input.bottleId, name, quantity]);
      } else {
        const [[row]] = await db.execute('SELECT id FROM cart_items WHERE id = ? AND user_id = ?', [input.id, this.userId]);
        if (!row) throw new InputError('Позиция не найдена.', 404);
        if (action === 'delete') await db.execute('DELETE FROM cart_items WHERE id = ? AND user_id = ?', [input.id, this.userId]);
        else await db.execute('UPDATE cart_items SET quantity = ? WHERE id = ? AND user_id = ?', [validate.quantity(input.quantity), input.id, this.userId]);
      }
      return current.read(true);
    });
  }

  async clear() {
    await this.db.execute('DELETE FROM cart_items WHERE user_id = ?', [this.userId]);
  }
}

class Order {
  constructor(db, userId) {
    this.db = db;
    this.userId = userId;
    this.cart = new Cart(db, userId);
    this.statuses = new OrderStatus(db);
  }

  async list() {
    const [orders] = await this.db.execute('SELECT id, status, total_minor, currency, created_at FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT 100', [this.userId]);
    return { orders };
  }

  async get(orderId) {
    const [[order]] = await this.db.execute('SELECT id, customer_name, phone, comment, status, total_minor, currency, created_at FROM orders WHERE id = ? AND user_id = ?', [orderId, this.userId]);
    if (!order) throw new InputError('Заказ не найден.', 404);
    const [items] = await this.db.execute('SELECT atmosphere_title, accent_name, bottle_name, volume_ml, perfume_name, quantity, unit_minor FROM order_items WHERE order_id = ? ORDER BY id', [orderId]);
    const [history] = await this.db.execute('SELECT from_status, to_status, event_kind, changed_at FROM order_status_history WHERE order_id = ? ORDER BY id', [orderId]);
    return { ...order, items, history };
  }

  async checkout(input) {
    const name = validate.text(input.name, 'Имя', 80);
    const phone = validate.phone(input.phone);
    const comment = validate.text(input.comment ?? '', 'Комментарий', 500, 0);
    if (typeof input.checkoutKey !== 'string' || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.checkoutKey)
      || typeof input.revision !== 'string' || !/^[a-f0-9]{64}$/.test(input.revision)) throw new InputError('Обновите корзину перед оформлением.');
    return transaction(this.db, this.userId, async db => {
      const scoped = new Order(db, this.userId);
      const [[existing]] = await db.execute('SELECT id FROM orders WHERE user_id = ? AND checkout_key = ?', [this.userId, input.checkoutKey]);
      if (existing) return scoped.get(existing.id);
      const current = await scoped.cart.read(true);
      if (!current.canCheckout) throw new InputError('Корзина пуста или содержит недоступные позиции.', 422);
      if (current.revision !== input.revision) throw new InputError('Состав или цены изменились. Проверьте обновлённую корзину и подтвердите заказ ещё раз.', 409);
      const [result] = await db.execute('INSERT INTO orders (user_id, checkout_key, customer_name, phone, comment, total_minor) VALUES (?, ?, ?, ?, ?, ?)',
        [this.userId, input.checkoutKey, name, phone, comment, current.totalMinor]);
      await scoped.statuses.record(result.insertId, this.userId, null, 'new', 'created');
      for (const item of current.items) {
        const q = item.quote;
        await db.execute(`INSERT INTO order_items (order_id, atmosphere_id, accent_id, bottle_id, atmosphere_title,
          accent_name, bottle_name, volume_ml, perfume_name, quantity, unit_minor) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [result.insertId, q.atmosphere.id, q.accent.id, q.bottle.id, q.atmosphere.title, q.accent.name,
          q.bottle.name, q.bottle.volumeMl, item.name, item.quantity, q.totalMinor]);
      }
      await scoped.cart.clear();
      return scoped.get(result.insertId);
    });
  }

  async repeat(orderId) {
    return transaction(this.db, this.userId, async db => {
      const current = new Cart(db, this.userId);
      const [[order]] = await db.execute('SELECT id FROM orders WHERE id = ? AND user_id = ?', [orderId, this.userId]);
      if (!order) throw new InputError('Заказ не найден.', 404);
      const [items] = await db.execute('SELECT atmosphere_id, accent_id, bottle_id, perfume_name, quantity FROM order_items WHERE order_id = ? ORDER BY id', [orderId]);
      const [[count]] = await db.execute('SELECT COUNT(*) AS n FROM cart_items WHERE user_id = ?', [this.userId]);
      if (!items.length || count.n + items.length > 20) throw new InputError('Для повтора заказа нужно освободить место в корзине (не более 20 композиций).', 422);
      for (const item of items) {
        try { await current.catalog.quote({ atmosphereId: item.atmosphere_id, accentId: item.accent_id, bottleId: item.bottle_id }, true); }
        catch (error) {
          if (error instanceof InputError) throw new InputError(`Композиция «${item.perfume_name}» больше недоступна. Соберите новый аромат в конструкторе. Корзина не изменена.`, 422);
          throw error;
        }
        await db.execute('INSERT INTO cart_items (user_id, atmosphere_id, accent_id, bottle_id, perfume_name, quantity) VALUES (?, ?, ?, ?, ?, ?)',
          [this.userId, item.atmosphere_id, item.accent_id, item.bottle_id, item.perfume_name, item.quantity]);
      }
      return current.read(true);
    });
  }
}

// Compatibility entry points; all business logic lives in the classes above.
function cart(db, userId, lock = false) { return new Cart(db, userId).read(lock); }
function changeCart(db, userId, action, input) { return new Cart(db, userId).change(action, input); }
function getOrder(db, userId, orderId) { return new Order(db, userId).get(orderId); }
function checkout(db, userId, input) { return new Order(db, userId).checkout(input); }
function repeatOrder(db, userId, orderId) { return new Order(db, userId).repeat(orderId); }
module.exports = { Cart, Order, cart, changeCart, checkout, getOrder, repeatOrder };
