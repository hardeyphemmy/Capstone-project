import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DomainError } from '../domain/errors.js';

const ASYNC_FUNCTION_PROTOTYPE = Object.getPrototypeOf(async function () {});
const CURRENT_SCHEMA_VERSION = 1;

function isUniqueConstraint(error) {
  return typeof error?.message === 'string'
    && error.message.startsWith('UNIQUE constraint failed:');
}

function eventData(event) {
  const { tiers, ...data } = event;
  return JSON.stringify(data);
}

function tierFromRow(row) {
  return {
    id: row.tier_id,
    name: row.name,
    priceKobo: row.price_kobo,
    capacity: row.capacity,
    sold: row.sold,
  };
}

function bookingFromRow(row) {
  return {
    id: row.id,
    reference: row.reference,
    eventId: row.event_id,
    tierId: row.tier_id,
    quantity: row.quantity,
    unitPriceKobo: row.unit_price_kobo,
    totalPriceKobo: row.total_price_kobo,
    status: row.status,
  };
}

class SqliteBookingReferenceLookup {
  #database;
  #bookings = new Map();

  constructor(database) {
    this.#database = database;
  }

  has(reference) {
    return Boolean(this.#database.prepare(
      'SELECT 1 FROM bookings WHERE reference = ?',
    ).get(reference));
  }

  get(reference) {
    const row = this.#database.prepare(
      'SELECT * FROM bookings WHERE reference = ?',
    ).get(reference);
    if (!row) {
      this.#bookings.delete(reference);
      return undefined;
    }

    const booking = this.#bookings.get(reference);
    if (booking) {
      Object.assign(booking, bookingFromRow(row));
      return booking;
    }

    const loadedBooking = bookingFromRow(row);
    this.#bookings.set(reference, loadedBooking);
    return loadedBooking;
  }

  add(booking) {
    if (!booking || typeof booking.reference !== 'string' || booking.reference.trim() === '') {
      throw new DomainError('VALIDATION', 'A booking reference is required.');
    }
    if (this.has(booking.reference)) {
      throw new DomainError('DUPLICATE_REFERENCE', 'Booking references must be unique.');
    }

    try {
      this.#database.prepare(`
        INSERT INTO bookings (
          id, reference, event_id, tier_id, quantity,
          unit_price_kobo, total_price_kobo, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        booking.id,
        booking.reference,
        booking.eventId,
        booking.tierId,
        booking.quantity,
        booking.unitPriceKobo,
        booking.totalPriceKobo,
        booking.status,
      );
    } catch (error) {
      if (isUniqueConstraint(error)) {
        throw new DomainError('DUPLICATE_REFERENCE', 'Booking references must be unique.');
      }
      throw error;
    }

    this.#bookings.set(booking.reference, booking);
    return booking;
  }

  size() {
    return this.#database.prepare('SELECT COUNT(*) AS count FROM bookings').get().count;
  }

  clearCache() {
    this.#bookings.clear();
  }
}

export class SQLiteRepository {
  #database;
  #bookingLookup;
  #transactionDepth = 0;

  constructor({ dbPath, initialize = true, busyTimeoutMs = 10000 } = {}) {
    if (typeof dbPath !== 'string' || dbPath.trim() === '') {
      throw new TypeError('A SQLite database path is required.');
    }
    if (!Number.isSafeInteger(busyTimeoutMs) || busyTimeoutMs < 0) {
      throw new TypeError('SQLite busy timeout must be a non-negative integer.');
    }

    if (dbPath !== ':memory:') {
      mkdirSync(dirname(resolve(dbPath)), { recursive: true });
    }

    this.#database = new DatabaseSync(dbPath);
    try {
      this.#database.exec('PRAGMA foreign_keys = ON;');
      this.#database.exec(`PRAGMA busy_timeout = ${busyTimeoutMs};`);
      if (initialize) {
        this.#database.exec('PRAGMA journal_mode = WAL;');
        this.#initializeSchema();
      }
    } catch (error) {
      try {
        this.#database.close();
      } catch (closeError) {
        throw new AggregateError(
          [error, closeError],
          'SQLite initialization and connection cleanup failed.',
        );
      }
      throw error;
    }
    this.#bookingLookup = new SqliteBookingReferenceLookup(this.#database);
  }

  #initializeSchema() {
    const schemaVersion = this.#schemaVersion();
    this.#assertSupportedSchemaVersion(schemaVersion);
    if (schemaVersion === CURRENT_SCHEMA_VERSION) return;

    this.#database.exec(`
      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY NOT NULL,
        data_json TEXT NOT NULL
      ) STRICT;

      CREATE TABLE IF NOT EXISTS ticket_tiers (
        event_id TEXT NOT NULL,
        tier_id TEXT NOT NULL,
        name TEXT NOT NULL,
        price_kobo INTEGER NOT NULL CHECK (price_kobo >= 0),
        capacity INTEGER NOT NULL CHECK (capacity >= 1),
        sold INTEGER NOT NULL CHECK (sold >= 0 AND sold <= capacity),
        PRIMARY KEY (event_id, tier_id),
        FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
      ) STRICT;

      CREATE TABLE IF NOT EXISTS bookings (
        reference TEXT PRIMARY KEY NOT NULL,
        id TEXT NOT NULL UNIQUE,
        event_id TEXT NOT NULL,
        tier_id TEXT NOT NULL,
        quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 10),
        unit_price_kobo INTEGER NOT NULL CHECK (unit_price_kobo >= 0),
        total_price_kobo INTEGER NOT NULL CHECK (total_price_kobo >= 0),
        status TEXT NOT NULL CHECK (
          status IN ('pending', 'paid', 'cancelled', 'expired')
        ),
        FOREIGN KEY (event_id, tier_id)
          REFERENCES ticket_tiers(event_id, tier_id)
      ) STRICT;
    `);

    this.#migrateToVersionOne();
  }

  #schemaVersion() {
    return this.#database.prepare('PRAGMA user_version').get().user_version;
  }

  #assertSupportedSchemaVersion(version) {
    if (version !== 0 && version !== CURRENT_SCHEMA_VERSION) {
      throw new Error(
        `Unsupported SQLite schema version ${version}; expected 0 or ${CURRENT_SCHEMA_VERSION}.`,
      );
    }
  }

  #migrateToVersionOne() {
    this.#database.exec('BEGIN IMMEDIATE;');
    try {
      const currentVersion = this.#schemaVersion();
      this.#assertSupportedSchemaVersion(currentVersion);
      if (currentVersion === CURRENT_SCHEMA_VERSION) {
        this.#database.exec('COMMIT;');
        return;
      }

      this.#database.exec(`
        CREATE TABLE users (
          id TEXT PRIMARY KEY NOT NULL,
          email TEXT NOT NULL COLLATE NOCASE UNIQUE
            CHECK (email = lower(trim(email))),
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL CHECK (role IN ('attendee', 'organizer', 'staff')),
          created_at TEXT NOT NULL
            DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        ) STRICT;

        ALTER TABLE events
          ADD COLUMN owner_id TEXT REFERENCES users(id) ON DELETE RESTRICT;
        ALTER TABLE bookings
          ADD COLUMN attendee_id TEXT REFERENCES users(id) ON DELETE RESTRICT;

        CREATE INDEX events_owner_id_idx ON events(owner_id);
        CREATE INDEX bookings_attendee_id_idx ON bookings(attendee_id);

        PRAGMA user_version = 1;
      `);
      this.#database.exec('COMMIT;');
    } catch (error) {
      try {
        this.#database.exec('ROLLBACK;');
      } catch (rollbackError) {
        throw new AggregateError(
          [error, rollbackError],
          'SQLite migration and rollback failed.',
        );
      }
      throw error;
    }
  }

  transaction(work) {
    if (typeof work !== 'function') {
      throw new TypeError('A transaction callback is required.');
    }
    if (Object.getPrototypeOf(work) === ASYNC_FUNCTION_PROTOTYPE) {
      throw new TypeError('SQLiteRepository.transaction accepts synchronous callbacks only.');
    }

    const outermost = this.#transactionDepth === 0;
    const savepoint = `repository_${this.#transactionDepth}`;
    this.#database.exec(outermost ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${savepoint}`);
    this.#transactionDepth += 1;

    try {
      const result = work();
      if (result && typeof result.then === 'function') {
        throw new TypeError('SQLite transaction callbacks must be synchronous.');
      }
      this.#database.exec(outermost ? 'COMMIT' : `RELEASE SAVEPOINT ${savepoint}`);
      return result;
    } catch (error) {
      try {
        if (outermost) {
          this.#database.exec('ROLLBACK');
        } else {
          this.#database.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`);
          this.#database.exec(`RELEASE SAVEPOINT ${savepoint}`);
        }
      } catch (rollbackError) {
        throw new AggregateError([error, rollbackError], 'SQLite transaction and rollback failed.');
      } finally {
        this.#bookingLookup.clearCache();
      }
      throw error;
    } finally {
      this.#transactionDepth -= 1;
    }
  }

  addEvent(event) {
    return this.transaction(() => {
      try {
        this.#database.prepare(
          'INSERT INTO events (id, data_json) VALUES (?, ?)',
        ).run(event.id, eventData(event));
      } catch (error) {
        if (isUniqueConstraint(error)) {
          throw new DomainError('DUPLICATE_EVENT', 'Event IDs must be unique.');
        }
        throw error;
      }
      this.#saveTiers(event);
      return event;
    });
  }

  getEvent(eventId) {
    const row = this.#database.prepare(
      'SELECT data_json FROM events WHERE id = ?',
    ).get(eventId);
    if (!row) return undefined;

    const tiers = this.#database.prepare(`
      SELECT tier_id, name, price_kobo, capacity, sold
      FROM ticket_tiers
      WHERE event_id = ?
      ORDER BY rowid
    `).all(eventId).map(tierFromRow);
    return { ...JSON.parse(row.data_json), tiers };
  }

  listEvents() {
    return this.#database.prepare('SELECT id FROM events ORDER BY rowid')
      .all()
      .map(({ id }) => this.getEvent(id));
  }

  saveEvent(event) {
    return this.transaction(() => {
      if (!Array.isArray(event?.tiers)) {
        throw new DomainError('VALIDATION', 'A valid event with ticket tiers is required.');
      }
      const result = this.#database.prepare(
        'UPDATE events SET data_json = ? WHERE id = ?',
      ).run(eventData(event), event.id);
      if (result.changes !== 1) {
        throw new DomainError('NOT_FOUND', 'Event not found.');
      }
      this.#saveTiers(event);
      return event;
    });
  }

  #saveTiers(event) {
    const upsertTier = this.#database.prepare(`
      INSERT INTO ticket_tiers (
        event_id, tier_id, name, price_kobo, capacity, sold
      ) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(event_id, tier_id) DO UPDATE SET
        name = excluded.name,
        price_kobo = excluded.price_kobo,
        capacity = excluded.capacity,
        sold = excluded.sold
    `);
    for (const tier of event.tiers ?? []) {
      upsertTier.run(
        event.id,
        tier.id,
        tier.name,
        tier.priceKobo,
        tier.capacity,
        tier.sold,
      );
    }
  }

  getBooking(reference) {
    return this.#bookingLookup.get(reference);
  }

  getBookingReferenceLookup() {
    return this.#bookingLookup;
  }

  saveBooking(booking) {
    const result = this.#database.prepare(`
      UPDATE bookings SET
        id = ?,
        event_id = ?,
        tier_id = ?,
        quantity = ?,
        unit_price_kobo = ?,
        total_price_kobo = ?,
        status = ?
      WHERE reference = ?
    `).run(
      booking.id,
      booking.eventId,
      booking.tierId,
      booking.quantity,
      booking.unitPriceKobo,
      booking.totalPriceKobo,
      booking.status,
      booking.reference,
    );
    if (result.changes !== 1) {
      throw new DomainError('BOOKING_NOT_FOUND', 'Booking not found.');
    }
    return booking;
  }

  reserveInventory(event, tier, quantity) {
    const result = this.#database.prepare(`
      UPDATE ticket_tiers
      SET sold = sold + ?
      WHERE event_id = ? AND tier_id = ? AND sold + ? <= capacity
    `).run(quantity, event.id, tier.id, quantity);
    if (result.changes !== 1) {
      throw new DomainError('SOLD_OUT', 'Not enough tickets remain in this tier.');
    }
    tier.sold += quantity;
    return tier.capacity - tier.sold;
  }

  releaseInventory(event, tier, quantity) {
    const result = this.#database.prepare(`
      UPDATE ticket_tiers
      SET sold = sold - ?
      WHERE event_id = ? AND tier_id = ? AND sold >= ?
    `).run(quantity, event.id, tier.id, quantity);
    if (result.changes !== 1) {
      throw new DomainError('INVENTORY_MISMATCH', 'Cannot release more tickets than have been sold.');
    }
    tier.sold -= quantity;
    return tier.capacity - tier.sold;
  }

  close() {
    this.#database.close();
  }
}
