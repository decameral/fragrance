const { InputError } = require('./quote');

class OrderStatus {
  constructor(db) { this.db = db; }

  async allowed(status, role) {
    const [rows] = await this.db.execute('SELECT to_status FROM order_status_transitions WHERE from_status = ? AND role_code = ? ORDER BY to_status', [status, role]);
    return rows.map(row => row.to_status);
  }

  // Called on the current transaction connection, for both creation and changes.
  async record(orderId, actorId, from, to, eventKind) {
    await this.db.execute('INSERT INTO order_status_history (order_id, from_status, to_status, actor_id, event_kind) VALUES (?, ?, ?, ?, ?)',
      [orderId, from, to, actorId, eventKind]);
  }

  async change(orderId, actorId, role, expected, next, ownOnly = false) {
    if (typeof expected !== 'string' || typeof next !== 'string'
        || !(await this.allowed(expected, role)).includes(next)) {
      throw new InputError('Недопустимый переход статуса.', 422);
    }
    const db = await this.db.getConnection();
    try {
      await db.beginTransaction();
      const [[order]] = await db.execute('SELECT user_id, status FROM orders WHERE id = ? FOR UPDATE', [orderId]);
      if (!order || (ownOnly && order.user_id !== actorId) || order.status !== expected) {
        throw new InputError('Заказ изменён или недоступен. Обновите список.', 409);
      }
      await db.execute('UPDATE orders SET status = ? WHERE id = ?', [next, orderId]);
      await new OrderStatus(db).record(orderId, actorId, expected, next, 'changed');
      await db.commit();
    } catch (error) { await db.rollback(); throw error; }
    finally { db.release(); }
  }
}
function allowed(db, status, role) { return new OrderStatus(db).allowed(status, role); }
function changeStatus(db, orderId, actorId, role, expected, next, ownOnly = false) {
  return new OrderStatus(db).change(orderId, actorId, role, expected, next, ownOnly);
}
module.exports = { OrderStatus, allowed, changeStatus };
