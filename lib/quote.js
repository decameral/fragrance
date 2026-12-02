class InputError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
function cents(value) {
  const match = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(String(value));
  if (!match) throw new Error('Invalid catalogue price');
  return Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
}
class Catalog {
  constructor(db) { this.db = db; }

  async atmospheres() {
    const [atmospheres] = await this.db.query('SELECT * FROM atmospheres WHERE active = TRUE ORDER BY title');
    const [accents] = await this.db.query(`SELECT n.*, aa.atmosphere_id FROM accents n
      JOIN atmosphere_accents aa ON aa.accent_id = n.id WHERE n.active = TRUE ORDER BY n.name`);
    return atmospheres.map(atmosphere => ({ ...atmosphere,
      accents: accents.filter(note => note.atmosphere_id === atmosphere.id)
        .map(({ atmosphere_id, ...note }) => note),
    }));
  }

  async bottles() {
    const [bottles] = await this.db.query('SELECT id, name, volume_ml, price FROM bottles WHERE active = TRUE ORDER BY volume_ml, price');
    return bottles;
  }

  async quote(input, lock = false) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new InputError('Выберите параметры аромата.');
    const { atmosphereId, accentId, bottleId } = input;
    if (![atmosphereId, accentId].every(id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,50}$/.test(id))
        || !Number.isSafeInteger(bottleId) || bottleId <= 0) {
      throw new InputError('Выберите атмосферу, совместимую ноту и флакон.');
    }
    const [[composition]] = await this.db.execute(`SELECT a.id AS atmosphere_id, a.title AS atmosphere_title,
      a.price_per_ml AS base_price, n.id AS accent_id, n.name AS accent_name, n.price_per_ml AS accent_price
      FROM atmospheres a JOIN atmosphere_accents aa ON aa.atmosphere_id = a.id
      JOIN accents n ON n.id = aa.accent_id WHERE a.id = ? AND n.id = ? AND a.active = TRUE AND n.active = TRUE` + (lock ? ' FOR SHARE' : ''), [atmosphereId, accentId]);
    if (!composition) throw new InputError('Эта нота недоступна для выбранной атмосферы.', 422);
    const [[bottle]] = await this.db.execute('SELECT id, name, volume_ml, price FROM bottles WHERE id = ? AND active = TRUE' + (lock ? ' FOR SHARE' : ''), [bottleId]);
    if (!bottle) throw new InputError('Выбранный флакон недоступен.', 422);
    let calcRow;
    try {
      [[calcRow]] = await this.db.execute(
        'SELECT `fn_calc_composition_unit_minor`(?, ?, ?) AS unit_minor',
        [atmosphereId, accentId, bottleId]
      );
    } catch (error) {
      // Older installations can calculate from the same locked catalogue rows
      // until the optional lab SQL function has been installed.
      if (error.code !== 'ER_SP_DOES_NOT_EXIST') throw error;
    }
    const totalMinor = calcRow && calcRow.unit_minor !== null && calcRow.unit_minor !== undefined
      ? Number(calcRow.unit_minor)
      : (cents(composition.base_price) + cents(composition.accent_price)) * bottle.volume_ml + cents(bottle.price);
    if (!Number.isSafeInteger(totalMinor)) throw new InputError('Стоимость превышает допустимую.', 422);
    return {
      atmosphere: { id: composition.atmosphere_id, title: composition.atmosphere_title },
      accent: { id: composition.accent_id, name: composition.accent_name },
      bottle: { id: bottle.id, name: bottle.name, volumeMl: bottle.volume_ml },
      totalMinor, currency: 'BYN',
    };
  }
}
// Retain the function export for existing scripts and callers.
function quote(db, input, lock = false) { return new Catalog(db).quote(input, lock); }
module.exports = { Catalog, quote, cents, InputError };
