import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { DomainError } from "../domain/errors.js";
import {
  normalizeSessionTimestamp,
  prepareNewSession,
} from "../domain/session.js";
import {
  normalizeUserEmail,
  prepareNewUser,
  toPublicUser,
} from "../domain/user.js";

const ASYNC_FUNCTION_PROTOTYPE = Object.getPrototypeOf(async function () {});
const CURRENT_SCHEMA_VERSION = 6;
const BUILD_5_TABLE_NAMES = ["bookings", "events", "ticket_tiers"];
const BUILD_5_COLUMNS = {
  events: [
    ["id", "TEXT", 1, 1],
    ["data_json", "TEXT", 1, 0],
  ],
  ticket_tiers: [
    ["event_id", "TEXT", 1, 1],
    ["tier_id", "TEXT", 1, 2],
    ["name", "TEXT", 1, 0],
    ["price_kobo", "INTEGER", 1, 0],
    ["capacity", "INTEGER", 1, 0],
    ["sold", "INTEGER", 1, 0],
  ],
  bookings: [
    ["reference", "TEXT", 1, 1],
    ["id", "TEXT", 1, 0],
    ["event_id", "TEXT", 1, 0],
    ["tier_id", "TEXT", 1, 0],
    ["quantity", "INTEGER", 1, 0],
    ["unit_price_kobo", "INTEGER", 1, 0],
    ["total_price_kobo", "INTEGER", 1, 0],
    ["status", "TEXT", 1, 0],
  ],
};
const BUILD_5_CHECKS = [
  ["ticket_tiers", /check\s*\(\s*price_kobo\s*>=\s*0\s*\)/],
  ["ticket_tiers", /check\s*\(\s*capacity\s*>=\s*1\s*\)/],
  [
    "ticket_tiers",
    /check\s*\(\s*sold\s*>=\s*0\s+and\s+sold\s*<=\s*capacity\s*\)/,
  ],
  ["bookings", /check\s*\(\s*quantity\s+between\s+1\s+and\s+10\s*\)/],
  ["bookings", /check\s*\(\s*unit_price_kobo\s*>=\s*0\s*\)/],
  ["bookings", /check\s*\(\s*total_price_kobo\s*>=\s*0\s*\)/],
  [
    "bookings",
    /check\s*\(\s*status\s+in\s*\(\s*'pending'\s*,\s*'paid'\s*,\s*'cancelled'\s*,\s*'expired'\s*\)\s*\)/,
  ],
];

function isUniqueConstraint(error) {
  return (
    typeof error?.message === "string" &&
    error.message.startsWith("UNIQUE constraint failed:")
  );
}

function eventData(event) {
  const { tiers, ownerId, ...data } = event;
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
    attendeeId: row.attendee_id,
    tierId: row.tier_id,
    quantity: row.quantity,
    unitPriceKobo: row.unit_price_kobo,
    totalPriceKobo: row.total_price_kobo,
    status: row.status,
    ...(row.created_at == null ? {} : { createdAt: row.created_at }),
    ...(row.expires_at == null ? {} : { expiresAt: row.expires_at }),
    ...(row.event_starts_at == null
      ? {}
      : { eventStartsAt: row.event_starts_at }),
    ...(row.refund_amount_kobo == null
      ? {}
      : { refundAmountKobo: row.refund_amount_kobo }),
    ...(row.refunded_at == null ? {} : { refundedAt: row.refunded_at }),
  };
}

function ticketFromRow(row) {
  return {
    id: row.id,
    bookingReference: row.booking_reference,
    attendeeId: row.attendee_id,
    eventId: row.event_id,
    tierId: row.tier_id,
    status: row.status,
    issuedAt: row.issued_at,
    checkedInAt: row.checked_in_at,
  };
}

class SqliteBookingReferenceLookup {
  #database;
  #bookings = new Map();

  constructor(database) {
    this.#database = database;
  }

  has(reference) {
    return Boolean(
      this.#database
        .prepare("SELECT 1 FROM bookings WHERE reference = ?")
        .get(reference),
    );
  }

  get(reference) {
    const row = this.#database
      .prepare("SELECT * FROM bookings WHERE reference = ?")
      .get(reference);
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
    if (
      !booking ||
      typeof booking.reference !== "string" ||
      booking.reference.trim() === ""
    ) {
      throw new DomainError("VALIDATION", "A booking reference is required.");
    }
    if (this.has(booking.reference)) {
      throw new DomainError(
        "DUPLICATE_REFERENCE",
        "Booking references must be unique.",
      );
    }

    try {
      this.#database
        .prepare(
          `
        INSERT INTO bookings (
          id, reference, event_id, tier_id, quantity,
          unit_price_kobo, total_price_kobo, status, attendee_id,
          created_at, expires_at, event_starts_at,
          refund_amount_kobo, refunded_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
        )
        .run(
          booking.id,
          booking.reference,
          booking.eventId,
          booking.tierId,
          booking.quantity,
          booking.unitPriceKobo,
          booking.totalPriceKobo,
          booking.status,
          booking.attendeeId ?? null,
          booking.createdAt ?? null,
          booking.expiresAt ?? null,
          booking.eventStartsAt ?? null,
          booking.refundAmountKobo ?? null,
          booking.refundedAt ?? null,
        );
    } catch (error) {
      if (isUniqueConstraint(error)) {
        throw new DomainError(
          "DUPLICATE_REFERENCE",
          "Booking references must be unique.",
        );
      }
      throw error;
    }

    this.#bookings.set(booking.reference, booking);
    return booking;
  }

  size() {
    return this.#database
      .prepare("SELECT COUNT(*) AS count FROM bookings")
      .get().count;
  }

  clearCache() {
    this.#bookings.clear();
  }

  snapshotCache() {
    return [...this.#bookings.entries()].map(([reference, booking]) => [
      reference,
      booking,
      { ...booking },
    ]);
  }

  restoreCache(snapshot) {
    this.#bookings.clear();
    for (const [reference, booking, value] of snapshot) {
      for (const key of Object.keys(booking)) {
        if (!Object.hasOwn(value, key)) delete booking[key];
      }
      Object.assign(booking, value);
      this.#bookings.set(reference, booking);
    }
  }
}

export class SQLiteRepository {
  #database;
  #bookingLookup;
  #transactionDepth = 0;

  constructor({ dbPath, initialize = true, busyTimeoutMs = 10000 } = {}) {
    if (typeof dbPath !== "string" || dbPath.trim() === "") {
      throw new TypeError("A SQLite database path is required.");
    }
    if (!Number.isSafeInteger(busyTimeoutMs) || busyTimeoutMs < 0) {
      throw new TypeError(
        "SQLite busy timeout must be a non-negative integer.",
      );
    }

    if (dbPath !== ":memory:") {
      mkdirSync(dirname(resolve(dbPath)), { recursive: true });
    }

    this.#database = new DatabaseSync(dbPath);
    try {
      this.#database.exec("PRAGMA foreign_keys = ON;");
      this.#database.exec(`PRAGMA busy_timeout = ${busyTimeoutMs};`);
      if (initialize) {
        this.#initializeSchema();
        this.#database.exec("PRAGMA journal_mode = WAL;");
      }
    } catch (error) {
      try {
        this.#database.close();
      } catch (closeError) {
        throw new AggregateError(
          [error, closeError],
          "SQLite initialization and connection cleanup failed.",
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

    this.#database.exec("BEGIN IMMEDIATE;");
    try {
      const currentVersion = this.#schemaVersion();
      this.#assertSupportedSchemaVersion(currentVersion);
      if (currentVersion === CURRENT_SCHEMA_VERSION) {
        this.#database.exec("COMMIT;");
        return;
      }

      if (currentVersion === 0) {
        const existingSchemaObjects = this.#database
          .prepare(
            `
          SELECT type, name
          FROM sqlite_master
          WHERE type IN ('table', 'view', 'trigger', 'index')
            AND name NOT LIKE 'sqlite_%'
          ORDER BY type, name
        `,
          )
          .all();
        if (existingSchemaObjects.length === 0) {
          this.#createBuild5Schema();
        } else {
          this.#validateBuild5Schema(existingSchemaObjects);
        }
        this.#migrateToVersionOne();
      }

      let migratedVersion = this.#schemaVersion();
      if (migratedVersion === 1) {
        this.#migrateToVersionTwo();
        migratedVersion = 2;
      }
      if (migratedVersion === 2) {
        this.#migrateToVersionThree();
        migratedVersion = 3;
      }
      if (migratedVersion === 3) {
        this.#migrateToVersionFour();
        migratedVersion = 4;
      }
      if (migratedVersion === 4) {
        this.#migrateToVersionFive();
        migratedVersion = 5;
      }
      if (migratedVersion === 5) {
        this.#migrateToVersionSix();
        migratedVersion = 6;
      }
      if (migratedVersion !== CURRENT_SCHEMA_VERSION) {
        throw new Error(
          `SQLite migration stopped at unexpected schema version ${migratedVersion}.`,
        );
      }
      this.#database.exec("COMMIT;");
    } catch (error) {
      try {
        this.#database.exec("ROLLBACK;");
      } catch (rollbackError) {
        throw new AggregateError(
          [error, rollbackError],
          "SQLite initialization and rollback failed.",
        );
      }
      throw error;
    }
  }

  #createBuild5Schema() {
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
  }

  #schemaVersion() {
    return this.#database.prepare("PRAGMA user_version").get().user_version;
  }

  #assertSupportedSchemaVersion(version) {
    if (
      !Number.isInteger(version) ||
      version < 0 ||
      version > CURRENT_SCHEMA_VERSION
    ) {
      throw new Error(
        `Unsupported SQLite schema version ${version}; expected a version from 0 to ${CURRENT_SCHEMA_VERSION}.`,
      );
    }
  }

  #validateBuild5Schema(existingSchemaObjects) {
    const unexpectedObjects = existingSchemaObjects.filter(
      ({ type }) => type !== "table",
    );
    if (unexpectedObjects.length > 0) {
      const descriptions = unexpectedObjects
        .map(({ type, name }) => `${type} ${name}`)
        .join(", ");
      throw new Error(
        `Incompatible version 0 SQLite schema: unexpected schema objects: ${descriptions}.`,
      );
    }

    const existingTables = existingSchemaObjects.map(({ name }) => name);
    if (
      JSON.stringify(existingTables) !== JSON.stringify(BUILD_5_TABLE_NAMES)
    ) {
      throw new Error(
        `Incompatible version 0 SQLite schema: expected Build 5 tables ` +
          `${BUILD_5_TABLE_NAMES.join(", ")}, found ${existingTables.join(", ") || "none"}.`,
      );
    }

    for (const [tableName, expectedColumns] of Object.entries(
      BUILD_5_COLUMNS,
    )) {
      const columns = this.#database
        .prepare(`PRAGMA table_info("${tableName}")`)
        .all();
      const actualColumns = columns.map(({ name, type, notnull, pk }) => [
        name,
        type.toUpperCase(),
        notnull,
        pk,
      ]);
      if (JSON.stringify(actualColumns) !== JSON.stringify(expectedColumns)) {
        throw new Error(
          `Incompatible version 0 SQLite schema: unexpected columns or primary key in ${tableName}.`,
        );
      }

      const tableInfo = this.#database
        .prepare(
          `
        SELECT strict FROM pragma_table_list
        WHERE name = ? AND type = 'table'
      `,
        )
        .get(tableName);
      if (tableInfo?.strict !== 1) {
        throw new Error(
          `Incompatible version 0 SQLite schema: ${tableName} must be a STRICT table.`,
        );
      }

      const definition = this.#database
        .prepare(
          `
        SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?
      `,
        )
        .get(tableName)
        ?.sql?.toLowerCase()
        .replace(/\s+/g, " ");
      for (const [checkedTable, constraint] of BUILD_5_CHECKS) {
        if (checkedTable === tableName && !constraint.test(definition ?? "")) {
          throw new Error(
            `Incompatible version 0 SQLite schema: required CHECK constraint is missing from ${tableName}.`,
          );
        }
      }
      const expectedCheckCount = BUILD_5_CHECKS.filter(
        ([checkedTable]) => checkedTable === tableName,
      ).length;
      const actualCheckCount = (definition?.match(/\bcheck\s*\(/g) ?? [])
        .length;
      if (actualCheckCount !== expectedCheckCount) {
        throw new Error(
          `Incompatible version 0 SQLite schema: unexpected CHECK constraints in ${tableName}.`,
        );
      }
    }

    this.#assertBuild5ForeignKeys("events", []);
    this.#assertBuild5ForeignKeys("ticket_tiers", [
      ["events", "event_id", "id", "NO ACTION", "CASCADE"],
    ]);
    this.#assertBuild5ForeignKeys("bookings", [
      ["ticket_tiers", "event_id", "event_id", "NO ACTION", "NO ACTION"],
      ["ticket_tiers", "tier_id", "tier_id", "NO ACTION", "NO ACTION"],
    ]);
    if (!this.#hasUniqueIndex("bookings", ["id"])) {
      throw new Error(
        "Incompatible version 0 SQLite schema: bookings.id must be unique.",
      );
    }
  }

  #assertBuild5ForeignKeys(tableName, expected) {
    const actual = this.#database
      .prepare(`PRAGMA foreign_key_list("${tableName}")`)
      .all()
      .map(({ table, from, to, on_update, on_delete }) => [
        table,
        from,
        to,
        on_update,
        on_delete,
      ])
      .sort((left, right) => left[1].localeCompare(right[1]));
    const normalizedExpected = [...expected].sort((left, right) =>
      left[1].localeCompare(right[1]),
    );
    if (JSON.stringify(actual) !== JSON.stringify(normalizedExpected)) {
      throw new Error(
        `Incompatible version 0 SQLite schema: unexpected foreign keys in ${tableName}.`,
      );
    }
  }

  #hasUniqueIndex(tableName, expectedColumns) {
    return this.#database
      .prepare(`PRAGMA index_list("${tableName}")`)
      .all()
      .filter(({ unique, partial }) => unique === 1 && partial === 0)
      .some(({ name }) => {
        const escapedName = name.replace(/"/g, '""');
        const columns = this.#database
          .prepare(`PRAGMA index_info("${escapedName}")`)
          .all()
          .map(({ name: columnName }) => columnName);
        return JSON.stringify(columns) === JSON.stringify(expectedColumns);
      });
  }

  #migrateToVersionOne() {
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
  }

  #migrateToVersionTwo() {
    this.#database.exec(`
      ALTER TABLE users
        ADD COLUMN full_name TEXT
          CHECK (full_name IS NULL OR length(trim(full_name)) BETWEEN 2 AND 120);
      ALTER TABLE users
        ADD COLUMN organization TEXT
          CHECK (organization IS NULL OR length(trim(organization)) BETWEEN 1 AND 160);

      CREATE TABLE sessions (
        id TEXT PRIMARY KEY NOT NULL CHECK (length(id) = 43),
        user_id TEXT NOT NULL,
        created_at TEXT NOT NULL
          DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        expires_at TEXT NOT NULL,
        revoked_at TEXT,
        csrf_token_hash TEXT NOT NULL CHECK (
          length(csrf_token_hash) = 64
          AND csrf_token_hash NOT GLOB '*[^0-9a-f]*'
        ),
        CHECK (
          julianday(created_at) IS NOT NULL
          AND julianday(expires_at) IS NOT NULL
          AND julianday(expires_at) > julianday(created_at)
        ),
        CHECK (
          revoked_at IS NULL
          OR (
            julianday(revoked_at) IS NOT NULL
            AND julianday(revoked_at) >= julianday(created_at)
          )
        ),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) STRICT;

      CREATE INDEX sessions_user_id_idx ON sessions(user_id);
      CREATE INDEX sessions_expires_at_idx ON sessions(expires_at);

      PRAGMA user_version = 2;
    `);
  }

  #migrateToVersionThree() {
    this.#database.exec(`
      ALTER TABLE bookings ADD COLUMN created_at TEXT;
      ALTER TABLE bookings ADD COLUMN expires_at TEXT;
      CREATE INDEX bookings_expiry_idx ON bookings(status, expires_at);
      PRAGMA user_version = 3;
    `);
  }

  #migrateToVersionFour() {
    this.#database.exec(`
      CREATE TABLE bookings_v4 (
        reference TEXT PRIMARY KEY NOT NULL,
        id TEXT NOT NULL UNIQUE,
        event_id TEXT NOT NULL,
        tier_id TEXT NOT NULL,
        quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 10),
        unit_price_kobo INTEGER NOT NULL CHECK (unit_price_kobo >= 0),
        total_price_kobo INTEGER NOT NULL CHECK (total_price_kobo >= 0),
        status TEXT NOT NULL CHECK (
          status IN ('pending', 'paid', 'cancelled', 'expired', 'refunded')
        ),
        attendee_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
        created_at TEXT,
        expires_at TEXT,
        event_starts_at TEXT,
        refund_amount_kobo INTEGER CHECK (
          refund_amount_kobo IS NULL
          OR (refund_amount_kobo >= 0 AND refund_amount_kobo <= total_price_kobo)
        ),
        refunded_at TEXT,
        CHECK (
          (status = 'refunded' AND refund_amount_kobo IS NOT NULL AND refunded_at IS NOT NULL)
          OR (status != 'refunded' AND refund_amount_kobo IS NULL AND refunded_at IS NULL)
        ),
        FOREIGN KEY (event_id, tier_id)
          REFERENCES ticket_tiers(event_id, tier_id)
      ) STRICT;

      INSERT INTO bookings_v4 (
        id, reference, event_id, tier_id, quantity,
        unit_price_kobo, total_price_kobo, status, attendee_id,
        created_at, expires_at
      )
      SELECT id, reference, event_id, tier_id, quantity,
        unit_price_kobo, total_price_kobo, status, attendee_id,
        created_at, expires_at
      FROM bookings;

      DROP TABLE bookings;
      ALTER TABLE bookings_v4 RENAME TO bookings;
      CREATE INDEX bookings_attendee_id_idx ON bookings(attendee_id);
      CREATE INDEX bookings_expiry_idx ON bookings(status, expires_at);
      PRAGMA user_version = 4;
    `);
  }

  #migrateToVersionFive() {
    this.#database.exec(`
      CREATE TABLE waitlist_entries (
        id TEXT PRIMARY KEY NOT NULL,
        event_id TEXT NOT NULL,
        tier_id TEXT NOT NULL,
        attendee_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 10),
        position INTEGER NOT NULL CHECK (position >= 1),
        queued_at TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('waiting', 'offered', 'fulfilled', 'expired')),
        UNIQUE (event_id, tier_id, position),
        FOREIGN KEY (event_id, tier_id)
          REFERENCES ticket_tiers(event_id, tier_id)
      ) STRICT;

      CREATE UNIQUE INDEX waitlist_active_attendee_idx
        ON waitlist_entries(event_id, tier_id, attendee_id)
        WHERE status IN ('waiting', 'offered');
      CREATE INDEX waitlist_fifo_idx
        ON waitlist_entries(event_id, tier_id, status, position, queued_at);

      CREATE TABLE waitlist_offers (
        id TEXT PRIMARY KEY NOT NULL,
        waitlist_entry_id TEXT NOT NULL UNIQUE REFERENCES waitlist_entries(id) ON DELETE RESTRICT,
        attendee_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        event_id TEXT NOT NULL,
        tier_id TEXT NOT NULL,
        quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 10),
        offered_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('active', 'accepted', 'expired')),
        accepted_at TEXT,
        booking_reference TEXT UNIQUE REFERENCES bookings(reference) ON DELETE RESTRICT,
        CHECK (julianday(offered_at) IS NOT NULL AND julianday(expires_at) IS NOT NULL
          AND julianday(expires_at) > julianday(offered_at)),
        CHECK (
          (status = 'accepted' AND accepted_at IS NOT NULL AND booking_reference IS NOT NULL)
          OR (status != 'accepted' AND accepted_at IS NULL AND booking_reference IS NULL)
        ),
        FOREIGN KEY (event_id, tier_id)
          REFERENCES ticket_tiers(event_id, tier_id)
      ) STRICT;
      CREATE INDEX waitlist_offers_attendee_idx ON waitlist_offers(attendee_id, status, expires_at);
      CREATE INDEX waitlist_offers_expiry_idx ON waitlist_offers(status, expires_at);
      PRAGMA user_version = 5;
    `);
  }

  #migrateToVersionSix() {
    this.#database.exec(`
      CREATE TABLE tickets (
        id TEXT PRIMARY KEY NOT NULL,
        booking_reference TEXT NOT NULL
          REFERENCES bookings(reference) ON DELETE RESTRICT,
        attendee_id TEXT NOT NULL
          REFERENCES users(id) ON DELETE RESTRICT,
        event_id TEXT NOT NULL,
        tier_id TEXT NOT NULL,
        status TEXT NOT NULL
          CHECK (status IN ('valid', 'checked_in', 'revoked')),
        issued_at TEXT NOT NULL,
        checked_in_at TEXT,
        CHECK (
          (status = 'valid' AND checked_in_at IS NULL)
          OR (status = 'checked_in' AND checked_in_at IS NOT NULL)
          OR (status = 'revoked' AND checked_in_at IS NULL)
        ),
        FOREIGN KEY (event_id, tier_id)
          REFERENCES ticket_tiers(event_id, tier_id)
      ) STRICT;

      CREATE INDEX tickets_booking_reference_idx
        ON tickets(booking_reference);
      CREATE INDEX tickets_attendee_id_idx
        ON tickets(attendee_id);

      PRAGMA user_version = 6;
    `);
  }

  createUser(input) {
    const user = prepareNewUser(input);
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    try {
      this.#database
        .prepare(
          `
        INSERT INTO users (
          id, email, password_hash, role, created_at, full_name, organization
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `,
        )
        .run(
          id,
          user.email,
          user.passwordHash,
          user.role,
          createdAt,
          user.fullName,
          user.organization,
        );
    } catch (error) {
      if (error?.message?.startsWith("UNIQUE constraint failed: users.email")) {
        throw new DomainError(
          "DUPLICATE_EMAIL",
          "An account already exists for that email.",
        );
      }
      throw error;
    }

    return this.findUserById(id);
  }

  findUserByEmail(email) {
    const normalizedEmail = normalizeUserEmail(email);
    const row = this.#database
      .prepare(
        `
      SELECT id, full_name, email, organization, role, created_at
      FROM users
      WHERE email = ?
    `,
      )
      .get(normalizedEmail);
    return row ? toPublicUser(row) : undefined;
  }

  findUserCredentialsByEmail(email) {
    const normalizedEmail = normalizeUserEmail(email);
    const row = this.#database
      .prepare(
        `
      SELECT
        id,
        full_name AS fullName,
        email,
        password_hash AS passwordHash,
        organization,
        role,
        created_at AS createdAt
      FROM users
      WHERE email = ?
    `,
      )
      .get(normalizedEmail);
    return row ? { ...row } : undefined;
  }

  findUserById(userId) {
    const row = this.#database
      .prepare(
        `
      SELECT id, full_name, email, organization, role, created_at
      FROM users
      WHERE id = ?
    `,
      )
      .get(userId);
    return row ? toPublicUser(row) : undefined;
  }

  createSession(input) {
    const session = prepareNewSession(input);
    if (!this.findUserById(session.userId)) {
      throw new DomainError("USER_NOT_FOUND", "Session user was not found.");
    }

    const id = randomBytes(32).toString("base64url");
    this.#database
      .prepare(
        `
      INSERT INTO sessions (id, user_id, created_at, expires_at, csrf_token_hash)
      VALUES (?, ?, ?, ?, ?)
    `,
      )
      .run(
        id,
        session.userId,
        session.createdAt,
        session.expiresAt,
        session.csrfTokenHash,
      );
    return this.findSessionById(id);
  }

  findSessionById(sessionId) {
    const row = this.#database
      .prepare(
        `
      SELECT id, user_id, created_at, expires_at, revoked_at, csrf_token_hash
      FROM sessions
      WHERE id = ?
    `,
      )
      .get(sessionId);
    if (!row) return undefined;
    return {
      id: row.id,
      userId: row.user_id,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      revokedAt: row.revoked_at,
      csrfTokenHash: row.csrf_token_hash,
    };
  }

  rotateSessionCsrfTokenHash(sessionId, csrfTokenHash, now) {
    if (
      typeof csrfTokenHash !== "string" ||
      !/^[a-f\d]{64}$/.test(csrfTokenHash)
    ) {
      throw new DomainError(
        "VALIDATION",
        "A valid CSRF token hash is required.",
      );
    }
    const nowTime = Date.parse(now);
    if (!Number.isFinite(nowTime)) {
      throw new DomainError(
        "VALIDATION",
        "A valid session timestamp is required.",
      );
    }

    this.#database
      .prepare(
        `
      UPDATE sessions
      SET csrf_token_hash = ?
      WHERE id = ? AND revoked_at IS NULL AND julianday(expires_at) > julianday(?)
    `,
      )
      .run(csrfTokenHash, sessionId, new Date(nowTime).toISOString());
    const session = this.findSessionById(sessionId);
    return session &&
      session.revokedAt === null &&
      Number.isFinite(Date.parse(session.expiresAt)) &&
      Date.parse(session.expiresAt) > nowTime
      ? session
      : undefined;
  }

  revokeSession(sessionId, revokedAt = new Date().toISOString()) {
    const session = this.findSessionById(sessionId);
    if (!session) return undefined;
    if (session.revokedAt === null) {
      const timestamp = normalizeSessionTimestamp(revokedAt, "revocation time");
      if (Date.parse(timestamp) < Date.parse(session.createdAt)) {
        throw new DomainError(
          "VALIDATION",
          "Session revocation cannot predate its creation.",
        );
      }
      this.#database
        .prepare(
          `
        UPDATE sessions SET revoked_at = ?
        WHERE id = ? AND revoked_at IS NULL
      `,
        )
        .run(timestamp, sessionId);
    }
    return this.findSessionById(sessionId);
  }

  transaction(work) {
    if (typeof work !== "function") {
      throw new TypeError("A transaction callback is required.");
    }
    if (Object.getPrototypeOf(work) === ASYNC_FUNCTION_PROTOTYPE) {
      throw new TypeError(
        "SQLiteRepository.transaction accepts synchronous callbacks only.",
      );
    }

    const cacheSnapshot = this.#bookingLookup.snapshotCache();
    const outermost = this.#transactionDepth === 0;
    const savepoint = `repository_${this.#transactionDepth}`;
    this.#database.exec(
      outermost ? "BEGIN IMMEDIATE" : `SAVEPOINT ${savepoint}`,
    );
    this.#transactionDepth += 1;

    try {
      const result = work();
      if (result && typeof result.then === "function") {
        throw new TypeError(
          "SQLite transaction callbacks must be synchronous.",
        );
      }
      this.#database.exec(
        outermost ? "COMMIT" : `RELEASE SAVEPOINT ${savepoint}`,
      );
      return result;
    } catch (error) {
      try {
        if (outermost) {
          this.#database.exec("ROLLBACK");
        } else {
          this.#database.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`);
          this.#database.exec(`RELEASE SAVEPOINT ${savepoint}`);
        }
      } catch (rollbackError) {
        throw new AggregateError(
          [error, rollbackError],
          "SQLite transaction and rollback failed.",
        );
      } finally {
        this.#bookingLookup.restoreCache(cacheSnapshot);
      }
      throw error;
    } finally {
      this.#transactionDepth -= 1;
    }
  }

  addEvent(event) {
    return this.transaction(() => {
      try {
        event.ownerId ??= null;
        this.#database
          .prepare(
            "INSERT INTO events (id, data_json, owner_id) VALUES (?, ?, ?)",
          )
          .run(event.id, eventData(event), event.ownerId ?? null);
      } catch (error) {
        if (isUniqueConstraint(error)) {
          throw new DomainError("DUPLICATE_EVENT", "Event IDs must be unique.");
        }
        throw error;
      }
      this.#saveTiers(event);
      return event;
    });
  }

  getEvent(eventId) {
    const row = this.#database
      .prepare("SELECT data_json, owner_id FROM events WHERE id = ?")
      .get(eventId);
    if (!row) return undefined;

    const tiers = this.#database
      .prepare(
        `
      SELECT tier_id, name, price_kobo, capacity, sold
      FROM ticket_tiers
      WHERE event_id = ?
      ORDER BY rowid
    `,
      )
      .all(eventId)
      .map(tierFromRow);
    return { ...JSON.parse(row.data_json), ownerId: row.owner_id, tiers };
  }

  listEvents() {
    return this.#database
      .prepare("SELECT id FROM events ORDER BY rowid")
      .all()
      .map(({ id }) => this.getEvent(id));
  }

  saveEvent(event) {
    return this.transaction(() => {
      if (!Array.isArray(event?.tiers)) {
        throw new DomainError(
          "VALIDATION",
          "A valid event with ticket tiers is required.",
        );
      }
      const result = this.#database
        .prepare("UPDATE events SET data_json = ?, owner_id = ? WHERE id = ?")
        .run(eventData(event), event.ownerId ?? null, event.id);
      if (result.changes !== 1) {
        throw new DomainError("NOT_FOUND", "Event not found.");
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

  listBookingsByAttendee(attendeeId) {
    return this.#database
      .prepare(
        `
      SELECT reference FROM bookings
      WHERE attendee_id = ?
      ORDER BY rowid
    `,
      )
      .all(attendeeId)
      .map(({ reference }) => this.#bookingLookup.get(reference));
  }

  listExpiredPendingBookings(now) {
    return this.#database
      .prepare(
        `
      SELECT reference FROM bookings
      WHERE status = 'pending' AND expires_at IS NOT NULL
        AND julianday(expires_at) <= julianday(?)
      ORDER BY expires_at, rowid
    `,
      )
      .all(new Date(now).toISOString())
      .map(({ reference }) => this.#bookingLookup.get(reference));
  }

  getBookingReferenceLookup() {
    return this.#bookingLookup;
  }

  saveBooking(booking) {
    const result = this.#database
      .prepare(
        `
      UPDATE bookings SET
        id = ?,
        event_id = ?,
        tier_id = ?,
        quantity = ?,
        unit_price_kobo = ?,
        total_price_kobo = ?,
        status = ?,
        attendee_id = ?,
        created_at = ?,
        expires_at = ?,
        event_starts_at = ?,
        refund_amount_kobo = ?,
        refunded_at = ?
      WHERE reference = ?
    `,
      )
      .run(
        booking.id,
        booking.eventId,
        booking.tierId,
        booking.quantity,
        booking.unitPriceKobo,
        booking.totalPriceKobo,
        booking.status,
        booking.attendeeId ?? null,
        booking.createdAt ?? null,
        booking.expiresAt ?? null,
        booking.eventStartsAt ?? null,
        booking.refundAmountKobo ?? null,
        booking.refundedAt ?? null,
        booking.reference,
      );
    if (result.changes !== 1) {
      throw new DomainError("BOOKING_NOT_FOUND", "Booking not found.");
    }
    return booking;
  }

  addTicket(ticket) {
    try {
      this.#database
        .prepare(
          `
          INSERT INTO tickets (
            id, booking_reference, attendee_id, event_id, tier_id,
            status, issued_at, checked_in_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `,
        )
        .run(
          ticket.id,
          ticket.bookingReference,
          ticket.attendeeId,
          ticket.eventId,
          ticket.tierId,
          ticket.status,
          ticket.issuedAt,
          ticket.checkedInAt,
        );
    } catch (error) {
      if (error.code === "ERR_SQLITE_ERROR") {
        throw new DomainError(
          "DUPLICATE_TICKET",
          "Ticket could not be stored.",
        );
      }
      throw error;
    }
    return ticket;
  }

  getTicket(id) {
    const row = this.#database
      .prepare("SELECT * FROM tickets WHERE id = ?")
      .get(id);
    return row ? ticketFromRow(row) : undefined;
  }

  listTicketsByBooking(bookingReference) {
    return this.#database
      .prepare(
        "SELECT * FROM tickets WHERE booking_reference = ? ORDER BY issued_at, id",
      )
      .all(bookingReference)
      .map(ticketFromRow);
  }

  listTicketsByAttendee(attendeeId) {
    return this.#database
      .prepare(
        "SELECT * FROM tickets WHERE attendee_id = ? ORDER BY issued_at, id",
      )
      .all(attendeeId)
      .map(ticketFromRow);
  }

  saveTicket(ticket) {
    const result = this.#database
      .prepare(
        `
        UPDATE tickets
        SET status = ?, checked_in_at = ?
        WHERE id = ?
      `,
      )
      .run(ticket.status, ticket.checkedInAt, ticket.id);

    if (result.changes !== 1) {
      throw new DomainError("TICKET_NOT_FOUND", "Ticket not found.");
    }
    return ticket;
  }

  reserveInventory(event, tier, quantity) {
    const result = this.#database
      .prepare(
        `
      UPDATE ticket_tiers
      SET sold = sold + ?
      WHERE event_id = ? AND tier_id = ? AND sold + ? <= capacity
    `,
      )
      .run(quantity, event.id, tier.id, quantity);
    if (result.changes !== 1) {
      throw new DomainError(
        "SOLD_OUT",
        "Not enough tickets remain in this tier.",
      );
    }
    tier.sold += quantity;
    return tier.capacity - tier.sold;
  }

  releaseInventory(event, tier, quantity) {
    const result = this.#database
      .prepare(
        `
      UPDATE ticket_tiers
      SET sold = sold - ?
      WHERE event_id = ? AND tier_id = ? AND sold >= ?
    `,
      )
      .run(quantity, event.id, tier.id, quantity);
    if (result.changes !== 1) {
      throw new DomainError(
        "INVENTORY_MISMATCH",
        "Cannot release more tickets than have been sold.",
      );
    }
    tier.sold -= quantity;
    return tier.capacity - tier.sold;
  }

  nextWaitlistPosition(eventId, tierId) {
    return this.#database
      .prepare(
        `
      SELECT COALESCE(MAX(position), 0) + 1 AS position
      FROM waitlist_entries WHERE event_id = ? AND tier_id = ?
    `,
      )
      .get(eventId, tierId).position;
  }

  addWaitlistEntry(entry) {
    try {
      this.#database
        .prepare(
          `
        INSERT INTO waitlist_entries (
          id, event_id, tier_id, attendee_id, quantity, position, queued_at, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
        )
        .run(
          entry.id,
          entry.eventId,
          entry.tierId,
          entry.attendeeId,
          entry.quantity,
          entry.position,
          entry.queuedAt,
          entry.status,
        );
    } catch (error) {
      if (isUniqueConstraint(error)) {
        throw new DomainError(
          "DUPLICATE_WAITLIST_ENTRY",
          "You already have an active waitlist entry for this ticket tier.",
        );
      }
      throw error;
    }
    return entry;
  }

  getWaitlistEntry(id) {
    const row = this.#database
      .prepare("SELECT * FROM waitlist_entries WHERE id = ?")
      .get(id);
    return row ? this.#waitlistEntryFromRow(row) : undefined;
  }

  listWaitlistEntries(eventId, tierId, status = undefined) {
    const rows =
      status === undefined
        ? this.#database
            .prepare(
              `SELECT * FROM waitlist_entries
          WHERE event_id = ? AND tier_id = ? ORDER BY position, queued_at, id`,
            )
            .all(eventId, tierId)
        : this.#database
            .prepare(
              `SELECT * FROM waitlist_entries
          WHERE event_id = ? AND tier_id = ? AND status = ? ORDER BY position, queued_at, id`,
            )
            .all(eventId, tierId, status);
    return rows.map((row) => this.#waitlistEntryFromRow(row));
  }

  #waitlistEntryFromRow(row) {
    return {
      id: row.id,
      eventId: row.event_id,
      tierId: row.tier_id,
      attendeeId: row.attendee_id,
      quantity: row.quantity,
      position: row.position,
      queuedAt: row.queued_at,
      status: row.status,
    };
  }

  saveWaitlistEntry(entry) {
    const result = this.#database
      .prepare(
        `
      UPDATE waitlist_entries SET status = ? WHERE id = ?
    `,
      )
      .run(entry.status, entry.id);
    if (result.changes !== 1)
      throw new DomainError("NOT_FOUND", "Waitlist entry not found.");
    return entry;
  }

  addWaitlistOffer(offer) {
    this.#database
      .prepare(
        `
      INSERT INTO waitlist_offers (
        id, waitlist_entry_id, attendee_id, event_id, tier_id, quantity,
        offered_at, expires_at, status, accepted_at, booking_reference
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        offer.id,
        offer.waitlistEntryId,
        offer.attendeeId,
        offer.eventId,
        offer.tierId,
        offer.quantity,
        offer.offeredAt,
        offer.expiresAt,
        offer.status,
        offer.acceptedAt ?? null,
        offer.bookingReference ?? null,
      );
    return offer;
  }

  getWaitlistOffer(id) {
    const row = this.#database
      .prepare("SELECT * FROM waitlist_offers WHERE id = ?")
      .get(id);
    return row ? this.#waitlistOfferFromRow(row) : undefined;
  }

  #waitlistOfferFromRow(row) {
    return {
      id: row.id,
      waitlistEntryId: row.waitlist_entry_id,
      attendeeId: row.attendee_id,
      eventId: row.event_id,
      tierId: row.tier_id,
      quantity: row.quantity,
      offeredAt: row.offered_at,
      expiresAt: row.expires_at,
      status: row.status,
      ...(row.accepted_at == null ? {} : { acceptedAt: row.accepted_at }),
      ...(row.booking_reference == null
        ? {}
        : { bookingReference: row.booking_reference }),
    };
  }

  saveWaitlistOffer(offer) {
    const result = this.#database
      .prepare(
        `
      UPDATE waitlist_offers SET status = ?, accepted_at = ?, booking_reference = ? WHERE id = ?
    `,
      )
      .run(
        offer.status,
        offer.acceptedAt ?? null,
        offer.bookingReference ?? null,
        offer.id,
      );
    if (result.changes !== 1)
      throw new DomainError("NOT_FOUND", "Waitlist offer not found.");
    return offer;
  }

  listActiveWaitlistOffers(attendeeId, now) {
    return this.#database
      .prepare(
        `
      SELECT * FROM waitlist_offers
      WHERE attendee_id = ? AND status = 'active' AND julianday(expires_at) > julianday(?)
      ORDER BY offered_at, id
    `,
      )
      .all(attendeeId, new Date(now).toISOString())
      .map((row) => this.#waitlistOfferFromRow(row));
  }

  listExpiredWaitlistOffers(now) {
    return this.#database
      .prepare(
        `
      SELECT * FROM waitlist_offers
      WHERE status = 'active' AND julianday(expires_at) <= julianday(?)
      ORDER BY expires_at, id
    `,
      )
      .all(new Date(now).toISOString())
      .map((row) => this.#waitlistOfferFromRow(row));
  }

  close() {
    this.#database.close();
  }
}
