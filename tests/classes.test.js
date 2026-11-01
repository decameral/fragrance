const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Catalog } = require('../lib/quote');
const { Cart } = require('../lib/shop');
const { UserSession } = require('../lib/user-session');

const row = { id: 7, perfume_name: 'Лес', quantity: 2, atmosphere_id: 'forest', accent_id: 'mint', bottle_id: 1 };
const composition = { atmosphere_id: 'forest', atmosphere_title: 'Лес', accent_id: 'mint', accent_name: 'Мята', base_price: '1.50', accent_price: '0.20' };
const bottle = { id: 1, name: 'Классический', volume_ml: 30, price: '10.00' };
function cartDatabase(available = true) {
  return { execute: async sql => [sql.includes('FROM cart_items') ? [row]
    : sql.includes('FROM atmospheres') ? (available ? [composition] : []) : [bottle]] };
}

test('class-based cart preserves the previous API shape and revision for pending checkouts', async () => {
  const result = await new Cart(cartDatabase(), 3).read();
  assert.deepEqual(result, {
    items: [{ id: 7, name: 'Лес', quantity: 2, atmosphereId: 'forest', accentId: 'mint', bottleId: 1,
      quote: { atmosphere: { id: 'forest', title: 'Лес' }, accent: { id: 'mint', name: 'Мята' },
        bottle: { id: 1, name: 'Классический', volumeMl: 30 }, totalMinor: 6100, currency: 'BYN' } }],
    totalMinor: 12200, currency: 'BYN',
    // Recorded from the implementation before the class refactor.
    revision: '1de82ac5c4bcf92de74dc60f1142bbb208f8828ed4944d2f0d73ba37a0d84b49',
    canCheckout: true,
  });
});

test('cart distinguishes unavailable compositions from database failures', async () => {
  const unavailable = await new Cart(cartDatabase(false), 3).read();
  assert.equal(unavailable.canCheckout, false);
  assert.equal(unavailable.totalMinor, 0);
  assert.equal(unavailable.items[0].error, 'Эта нота недоступна для выбранной атмосферы.');
  const failure = new Error('Database unavailable');
  const db = { execute: async sql => { if (sql.includes('FROM cart_items')) return [[row]]; throw failure; } };
  await assert.rejects(new Cart(db, 3).read(), error => error === failure);
});

test('catalog retains nested accents and original fields in the public API', async () => {
  const atmosphere = { id: 'forest', title: 'Лес', base_accord: ['Хвоя'], active: 1, price_per_ml: '1.50' };
  const accent = { id: 'mint', name: 'Мята', price_per_ml: '0.20', active: 1 };
  const db = { query: async sql => [sql.includes('SELECT * FROM atmospheres') ? [atmosphere]
    : [{ ...accent, atmosphere_id: 'forest' }, { ...accent, atmosphere_id: 'other' }]] };
  assert.deepEqual(await new Catalog(db).atmospheres(), [{ ...atmosphere, accents: [accent] }]);
});

test('sign-in saves the regenerated session and invalidates its previous CSRF token', async () => {
  const previousToken = 'a'.repeat(64);
  let saved = false;
  const req = { session: { csrfToken: previousToken,
    regenerate(callback) {
      req.session = { save(done) { saved = true; done(); } };
      callback();
    },
  } };
  const current = new UserSession(req, {});
  await current.signIn(7);
  assert.equal(saved, true);
  assert.equal(req.session.userId, 7);
  assert.match(current.token(), /^[a-f0-9]{64}$/);
  assert.notEqual(current.token(), previousToken);
  assert.throws(() => current.checkCsrf(previousToken), { status: 403 });
  assert.throws(() => current.checkCsrf('x'.repeat(64)), { status: 403 });
  assert.doesNotThrow(() => current.checkCsrf(current.token()));
});
