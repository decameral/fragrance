const { createPool } = require('./pool');

const pool = createPool();

async function getOrderCompositionDetails(orderId = null) {
  if (orderId !== null && orderId !== undefined) {
    const [rows] = await pool.execute(
      'SELECT * FROM `v_order_composition_details` WHERE order_id = ? ORDER BY order_item_id ASC',
      [Number(orderId)]
    );
    return rows;
  }
  const [rows] = await pool.query(
    'SELECT * FROM `v_order_composition_details` ORDER BY order_id DESC, order_item_id ASC'
  );
  return rows;
}

async function calcCompositionUnitMinor({ atmosphereId, accentId, bottleId }) {
  const [rows] = await pool.execute(
    'SELECT `fn_calc_composition_unit_minor`(?, ?, ?) AS unit_minor',
    [atmosphereId, accentId, Number(bottleId)]
  );
  return Number(rows[0]?.unit_minor ?? 0);
}

async function searchOrders({
  status = null,
  customerQuery = null,
  dateFrom = null,
  dateTo = null,
  minTotalMinor = null,
} = {}) {
  const [resultSets] = await pool.query(
    'CALL `sp_search_orders`(?, ?, ?, ?, ?)',
    [
      status || null,
      customerQuery || null,
      dateFrom || null,
      dateTo || null,
      minTotalMinor !== null && minTotalMinor !== undefined ? Number(minTotalMinor) : null,
    ]
  );
  return resultSets[0] || [];
}

async function getCompletedOrdersReport({ dateFrom = null, dateTo = null } = {}) {
  const [resultSets] = await pool.query(
    'CALL `sp_report_completed_orders`(?, ?)',
    [dateFrom || null, dateTo || null]
  );
  return resultSets[0] || [];
}

async function getOrdersAuditHistory(limit = 50) {
  const safeLimit = Number.isInteger(limit) && limit > 0 ? limit : 50;
  const [rows] = await pool.query(
    'SELECT history_id, order_id, operation_date, operation_type, old_value, new_value, performed_by FROM `orders_audit_history` ORDER BY history_id DESC LIMIT ?',
    [safeLimit]
  );
  return rows;
}

module.exports = {
  pool,
  getOrderCompositionDetails,
  calcCompositionUnitMinor,
  searchOrders,
  getCompletedOrdersReport,
  getOrdersAuditHistory,
};