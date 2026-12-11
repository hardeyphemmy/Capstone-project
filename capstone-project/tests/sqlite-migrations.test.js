import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { SQLiteRepository } from "../src/data/sqlite-repository.js";
import {
  addTicketTier,
  createEvent,
  publishEvent,
} from "../src/domain/event.js";
import { createTicketTier } from "../src/domain/ticket-tier.js";
import { clearScreenDown } from "node:readline";

const BUILD_5_SCHEMA = `
  CREATE TABLE events (
    id TEXT PRIMARY KEY NOT NULL,
    data_json TEXT NOT NULL
  ) STRICT;

  CREATE TABLE ticket_tiers (
    event_id TEXT NOT NULL,
    tier_id TEXT NOT NULL,
    name TEXT NOT NULL,
    price_kobo INTEGER NOT NULL CHECK (price_kobo >= 0),
    capacity INTEGER NOT NULL CHECK (capacity >= 1),
    sold INTEGER NOT NULL CHECK (sold >= 0 AND sold <= capacity),
    PRIMARY KEY (event_id, tier_id),
    FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
  ) STRICT;

  CREATE TABLE bookings (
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
`;

const VERSION_1_MIGRATION = `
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
`;

async function createDatabasePath(t) {
  const directory = await mkdtemp(join(tmpdir(), "ticketing-migration-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return join(directory, "events.sqlite");
}

function createBuild5Database(dbPath, schema = BUILD_5_SCHEMA) {
  const database = new DatabaseSync(dbPath);
  try {
    database.exec(schema);
  } finally {
    database.close();
  }
}

async function seedBuild5Data(dbPath) {
  createBuild5Database(dbPath);
  const event = createEvent({
    title: "Legacy Event",
    city: "Lagos",
    venue: "Community Hall",
    date: "2027-01-15T18:00:00.000Z",
  });
  const tier = createTicketTier({
    name: "General",
    priceKobo: 1750,
    capacity: 5,
  });
  addTicketTier(event, tier);
  publishEvent(event);
  tier.sold = 2;
  const booking = {
    id: "legacy-booking-id",
    reference: "legacy-booking-reference",
    eventId: event.id,
    attendeeId: null,
    tierId: tier.id,
    quantity: 2,
    unitPriceKobo: tier.priceKobo,
    totalPriceKobo: tier.priceKobo * 2,
    status: "paid",
  };

  const database = new DatabaseSync(dbPath);
  try {
    const { tiers, ...eventData } = event;
    database
      .prepare("INSERT INTO events (id, data_json) VALUES (?, ?)")
      .run(event.id, JSON.stringify(eventData));
    database
      .prepare(
        `
      INSERT INTO ticket_tiers (
        event_id, tier_id, name, price_kobo, capacity, sold
      ) VALUES (?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        event.id,
        tier.id,
        tier.name,
        tier.priceKobo,
        tier.capacity,
        tier.sold,
      );
    database
      .prepare(
        `
      INSERT INTO bookings (
        reference, id, event_id, tier_id, quantity,
        unit_price_kobo, total_price_kobo, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        booking.reference,
        booking.id,
        booking.eventId,
        booking.tierId,
        booking.quantity,
        booking.unitPriceKobo,
        booking.totalPriceKobo,
        booking.status,
      );
  } finally {
    database.close();
  }

  return {
    event: { ...event, ownerId: null },
    booking,
  };
}

async function seedVersionOneData(dbPath) {
  const data = await seedBuild5Data(dbPath);
  const database = new DatabaseSync(dbPath);
  const user = {
    id: "existing-version-1-user",
    email: "legacy.organizer@example.com",
    passwordHash: "already-stored-hash",
    role: "organizer",
    createdAt: "2026-01-01T00:00:00.000Z",
  };
  try {
    database.exec(VERSION_1_MIGRATION);
    database
      .prepare(
        `
      INSERT INTO users (id, email, password_hash, role, created_at)
      VALUES (?, ?, ?, ?, ?)
    `,
      )
      .run(user.id, user.email, user.passwordHash, user.role, user.createdAt);
    database
      .prepare("UPDATE events SET owner_id = ? WHERE id = ?")
      .run(user.id, data.event.id);
    database
      .prepare("UPDATE bookings SET attendee_id = ? WHERE reference = ?")
      .run(user.id, data.booking.reference);
  } finally {
    database.close();
  }
  return {
    ...data,
    event: { ...data.event, ownerId: user.id },
    booking: { ...data.booking, attendeeId: user.id },
    user,
  };
}
test("fresh SQLite databases migrate through version 6 with waitlist and ticket tables and booking refunds", async (t) => {
  const dbPath = await createDatabasePath(t);
  const repository = new SQLiteRepository({ dbPath });
  const database = new DatabaseSync(dbPath);
  try {
    assert.equal(database.prepare("PRAGMA user_version").get().user_version, 6);
    assert.deepEqual(
      database
        .prepare("PRAGMA table_info(waitlist_entries)")
        .all()
        .map(({ name }) => name),
      [
        "id",
        "event_id",
        "tier_id",
        "attendee_id",
        "quantity",
        "position",
        "queued_at",
        "status",
      ],
    );
    assert.deepEqual(
      database
        .prepare("PRAGMA table_info(waitlist_offers)")
        .all()
        .map(({ name }) => name),
      [
        "id",
        "waitlist_entry_id",
        "attendee_id",
        "event_id",
        "tier_id",
        "quantity",
        "offered_at",
        "expires_at",
        "status",
        "accepted_at",
        "booking_reference",
      ],
    );
    assert.equal(
      database
        .prepare(
          "SELECT strict FROM pragma_table_list WHERE name = 'waitlist_entries'",
        )
        .get().strict,
      1,
    );
    assert.equal(
      database
        .prepare(
          "SELECT strict FROM pragma_table_list WHERE name = 'waitlist_offers'",
        )
        .get().strict,
      1,
    );
    assert.deepEqual(
      database
        .prepare("PRAGMA table_info(bookings)")
        .all()
        .slice(-5)
        .map(({ name }) => name),
      [
        "created_at",
        "expires_at",
        "event_starts_at",
        "refund_amount_kobo",
        "refunded_at",
      ],
    );
    assert.equal(
      database
        .prepare("SELECT strict FROM pragma_table_list WHERE name = 'users'")
        .get().strict,
      1,
    );

    const userColumns = database.prepare("PRAGMA table_info(users)").all();
    assert.deepEqual(
      userColumns.map(({ name }) => name),
      [
        "id",
        "email",
        "password_hash",
        "role",
        "created_at",
        "full_name",
        "organization",
      ],
    );
    assert.equal(userColumns.find(({ name }) => name === "id").pk, 1);
    assert.equal(
      database
        .prepare("SELECT strict FROM pragma_table_list WHERE name = 'sessions'")
        .get().strict,
      1,
    );
    assert.deepEqual(
      database
        .prepare("PRAGMA table_info(sessions)")
        .all()
        .map(({ name }) => name),
      [
        "id",
        "user_id",
        "created_at",
        "expires_at",
        "revoked_at",
        "csrf_token_hash",
      ],
    );

    const eventOwner = database
      .prepare("PRAGMA table_info(events)")
      .all()
      .find(({ name }) => name === "owner_id");
    const bookingAttendee = database
      .prepare("PRAGMA table_info(bookings)")
      .all()
      .find(({ name }) => name === "attendee_id");
    assert.equal(eventOwner.type, "TEXT");
    assert.equal(eventOwner.notnull, 0);
    assert.equal(bookingAttendee.type, "TEXT");
    assert.equal(bookingAttendee.notnull, 0);
    assert.ok(
      database
        .prepare("SELECT name FROM pragma_index_list('events')")
        .all()
        .some(({ name }) => name === "events_owner_id_idx"),
    );
    assert.ok(
      database
        .prepare("SELECT name FROM pragma_index_list('bookings')")
        .all()
        .some(({ name }) => name === "bookings_attendee_id_idx"),
    );
    assert.ok(
      database
        .prepare("SELECT name FROM pragma_index_list('sessions')")
        .all()
        .some(({ name }) => name === "sessions_user_id_idx"),
    );
    assert.ok(
      database
        .prepare("SELECT name FROM pragma_index_list('sessions')")
        .all()
        .some(({ name }) => name === "sessions_expires_at_idx"),
    );
    for (const [table, column] of [
      ["events", "owner_id"],
      ["bookings", "attendee_id"],
    ]) {
      const foreignKey = database
        .prepare(`PRAGMA foreign_key_list(${table})`)
        .all()
        .find(({ from }) => from === column);
      assert.equal(foreignKey.table, "users");
      assert.equal(foreignKey.to, "id");
      assert.equal(foreignKey.on_delete, "RESTRICT");
    }

    database
      .prepare(
        `
      INSERT INTO users (id, email, password_hash, role)
      VALUES (?, ?, ?, ?)
    `,
      )
      .run("user-1", "attendee@example.com", "test-hash", "attendee");
    const user = database
      .prepare("SELECT * FROM users WHERE id = ?")
      .get("user-1");
    assert.match(
      user.created_at,
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
    );
    assert.ok(Number.isFinite(Date.parse(user.created_at)));
    assert.throws(
      () =>
        database
          .prepare(
            `
        INSERT INTO users (id, email, password_hash, role)
        VALUES (?, ?, ?, ?)
      `,
          )
          .run("user-2", "ATTENDEE@example.com", "test-hash", "attendee"),
      /constraint failed/i,
    );
    assert.throws(
      () =>
        database
          .prepare(
            `
        INSERT INTO users (id, email, password_hash, role)
        VALUES (?, ?, ?, ?)
      `,
          )
          .run("user-3", "staff@example.com", "test-hash", "admin"),
      /constraint failed/i,
    );
  } finally {
    database.close();
    repository.close();
  }
});

test("migration preserves all Build 5 events, tiers, bookings and inventory", async (t) => {
  const dbPath = await createDatabasePath(t);
  const before = await seedBuild5Data(dbPath);
  const repository = new SQLiteRepository({ dbPath });
  const database = new DatabaseSync(dbPath);
  try {
    assert.deepEqual(repository.getEvent(before.event.id), before.event);
    assert.deepEqual(
      repository.getBooking(before.booking.reference),
      before.booking,
    );
    assert.equal(database.prepare("PRAGMA user_version").get().user_version, 6);
    assert.equal(
      repository.getBooking(before.booking.reference).expiresAt,
      undefined,
    );
    assert.equal(
      database.prepare("SELECT COUNT(*) AS count FROM events").get().count,
      1,
    );
    assert.equal(
      database.prepare("SELECT COUNT(*) AS count FROM ticket_tiers").get()
        .count,
      1,
    );
    assert.equal(
      database.prepare("SELECT COUNT(*) AS count FROM bookings").get().count,
      1,
    );
    assert.equal(
      database
        .prepare("SELECT owner_id FROM events WHERE id = ?")
        .get(before.event.id).owner_id,
      null,
    );
    assert.equal(
      database
        .prepare("SELECT attendee_id FROM bookings WHERE reference = ?")
        .get(before.booking.reference).attendee_id,
      null,
    );
  } finally {
    database.close();
    repository.close();
  }
});

test("an existing version 1 database migrates to version 6 without changing its data", async (t) => {
  const dbPath = await createDatabasePath(t);
  const before = await seedVersionOneData(dbPath);
  const repository = new SQLiteRepository({ dbPath });
  const database = new DatabaseSync(dbPath);
  try {
    assert.equal(database.prepare("PRAGMA user_version").get().user_version, 6);
    assert.deepEqual(repository.getEvent(before.event.id), before.event);
    assert.deepEqual(
      repository.getBooking(before.booking.reference),
      before.booking,
    );
    assert.deepEqual(repository.findUserById(before.user.id), {
      id: before.user.id,
      fullName: null,
      email: before.user.email,
      organization: null,
      role: before.user.role,
      createdAt: before.user.createdAt,
    });
    assert.equal(
      database
        .prepare("SELECT owner_id FROM events WHERE id = ?")
        .get(before.event.id).owner_id,
      before.user.id,
    );
    assert.equal(
      database
        .prepare("SELECT attendee_id FROM bookings WHERE reference = ?")
        .get(before.booking.reference).attendee_id,
      before.user.id,
    );
  } finally {
    database.close();
    repository.close();
  }
});

test("failed fresh SQLite initialization rolls back tables and schema version", async (t) => {
  const dbPath = await createDatabasePath(t);
  const originalExec = DatabaseSync.prototype.exec;
  DatabaseSync.prototype.exec = function (sql) {
    if (
      typeof sql === "string" &&
      sql.includes("CREATE INDEX bookings_attendee_id_idx")
    ) {
      throw new Error("injected migration failure");
    }
    return originalExec.call(this, sql);
  };

  try {
    assert.throws(
      () => new SQLiteRepository({ dbPath }),
      /injected migration failure/,
    );
  } finally {
    DatabaseSync.prototype.exec = originalExec;
  }

  const database = new DatabaseSync(dbPath);
  try {
    assert.equal(database.prepare("PRAGMA user_version").get().user_version, 0);
    assert.deepEqual(
      database
        .prepare(
          `
        SELECT name FROM sqlite_master
        WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
        ORDER BY name
      `,
        )
        .all(),
      [],
    );
  } finally {
    database.close();
  }
});

test("incompatible version 0 schemas are rejected without modification", async (t) => {
  const incompatibleSchemas = [
    [
      "extra column",
      BUILD_5_SCHEMA.replace(
        "data_json TEXT NOT NULL",
        "data_json TEXT NOT NULL, unexpected TEXT",
      ),
      /unexpected columns or primary key in events/,
      undefined,
    ],
    [
      "missing primary key",
      BUILD_5_SCHEMA.replace(
        "id TEXT PRIMARY KEY NOT NULL",
        "id TEXT NOT NULL",
      ),
      /unexpected columns or primary key in events/,
      undefined,
    ],
    [
      "missing foreign key",
      BUILD_5_SCHEMA.replace(
        "PRIMARY KEY (event_id, tier_id),\n" +
          "    FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE",
        "PRIMARY KEY (event_id, tier_id)",
      ),
      /unexpected foreign keys in ticket_tiers/,
      undefined,
    ],
    [
      "missing CHECK constraint",
      BUILD_5_SCHEMA.replace(
        "capacity INTEGER NOT NULL CHECK (capacity >= 1)",
        "capacity INTEGER NOT NULL",
      ),
      /required CHECK constraint is missing from ticket_tiers/,
      undefined,
    ],
    [
      "missing unique booking ID",
      BUILD_5_SCHEMA.replace("id TEXT NOT NULL UNIQUE", "id TEXT NOT NULL"),
      /bookings.id must be unique/,
      undefined,
    ],
    [
      "unexpected view",
      BUILD_5_SCHEMA,
      /unexpected schema objects: view unexpected_view/,
      "CREATE VIEW unexpected_view AS SELECT id FROM events;",
    ],
    [
      "unexpected trigger",
      BUILD_5_SCHEMA,
      /unexpected schema objects: trigger unexpected_trigger/,
      `CREATE TRIGGER unexpected_trigger
       AFTER INSERT ON events
       BEGIN
         SELECT 1;
       END;`,
    ],
    [
      "unexpected explicit index",
      BUILD_5_SCHEMA,
      /unexpected schema objects: index unexpected_events_index/,
      "CREATE INDEX unexpected_events_index ON events(data_json);",
    ],
  ];

  for (const [
    description,
    schema,
    errorPattern,
    additionalSql,
  ] of incompatibleSchemas) {
    await t.test(description, async (subtest) => {
      const dbPath = await createDatabasePath(subtest);
      createBuild5Database(dbPath, schema);
      const database = new DatabaseSync(dbPath);
      if (additionalSql) database.exec(additionalSql);
      const originalSchema = database
        .prepare(
          `
        SELECT type, name, sql
        FROM sqlite_master
        WHERE name NOT LIKE 'sqlite_%'
        ORDER BY type, name
      `,
        )
        .all();
      database.close();

      assert.throws(() => new SQLiteRepository({ dbPath }), errorPattern);

      const verificationDatabase = new DatabaseSync(dbPath);
      try {
        assert.equal(
          verificationDatabase.prepare("PRAGMA user_version").get()
            .user_version,
          0,
        );
        assert.deepEqual(
          verificationDatabase
            .prepare(
              `
            SELECT type, name, sql
            FROM sqlite_master
            WHERE name NOT LIKE 'sqlite_%'
            ORDER BY type, name
          `,
            )
            .all(),
          originalSchema,
        );
      } finally {
        verificationDatabase.close();
      }
    });
  }
});

test("reopening a migrated version 1 database preserves schema and ownership data", async (t) => {
  const dbPath = await createDatabasePath(t);
  const before = await seedVersionOneData(dbPath);
  const migratedRepository = new SQLiteRepository({ dbPath });
  migratedRepository.close();

  const database = new DatabaseSync(dbPath);
  try {
    database
      .prepare(
        `
      INSERT INTO users (id, email, password_hash, role)
      VALUES ('owner-1', 'owner@example.com', 'test-hash', 'organizer')
    `,
      )
      .run();
    database
      .prepare("UPDATE events SET owner_id = ? WHERE id = ?")
      .run("owner-1", before.event.id);
    database
      .prepare("UPDATE bookings SET attendee_id = ? WHERE reference = ?")
      .run("owner-1", before.booking.reference);
  } finally {
    database.close();
  }

  const reopenedRepository = new SQLiteRepository({ dbPath });
  const reopenedDatabase = new DatabaseSync(dbPath);
  try {
    assert.equal(
      reopenedDatabase.prepare("PRAGMA user_version").get().user_version,
      6,
    );
    assert.equal(
      reopenedDatabase
        .prepare("SELECT owner_id FROM events WHERE id = ?")
        .get(before.event.id).owner_id,
      "owner-1",
    );
    assert.equal(
      reopenedDatabase
        .prepare("SELECT attendee_id FROM bookings WHERE reference = ?")
        .get(before.booking.reference).attendee_id,
      "owner-1",
    );
    assert.equal(reopenedRepository.getEvent(before.event.id).tiers[0].sold, 2);
  } finally {
    reopenedDatabase.close();
    reopenedRepository.close();
  }
});

test("SQLite enforces owner and attendee foreign keys and restricts user deletion", async (t) => {
  const dbPath = await createDatabasePath(t);
  const before = await seedBuild5Data(dbPath);
  const repository = new SQLiteRepository({ dbPath });
  const database = new DatabaseSync(dbPath);
  try {
    database.exec("PRAGMA foreign_keys = ON;");
    assert.throws(
      () =>
        database
          .prepare(
            `
        INSERT INTO events (id, data_json, owner_id)
        VALUES ('orphan-event', '{}', 'missing-user')
      `,
          )
          .run(),
      /FOREIGN KEY constraint failed/,
    );
    assert.throws(
      () =>
        database
          .prepare("UPDATE bookings SET attendee_id = ? WHERE reference = ?")
          .run("missing-user", before.booking.reference),
      /FOREIGN KEY constraint failed/,
    );

    database
      .prepare(
        `
      INSERT INTO users (id, email, password_hash, role)
      VALUES ('referenced-user', 'referenced@example.com', 'test-hash', 'attendee')
    `,
      )
      .run();
    database
      .prepare("UPDATE events SET owner_id = ? WHERE id = ?")
      .run("referenced-user", before.event.id);
    database
      .prepare("UPDATE bookings SET attendee_id = ? WHERE reference = ?")
      .run("referenced-user", before.booking.reference);
    assert.throws(
      () =>
        database
          .prepare("DELETE FROM users WHERE id = ?")
          .run("referenced-user"),
      /FOREIGN KEY constraint failed/,
    );
  } finally {
    database.close();
    repository.close();
  }
});

test("unknown or future SQLite schema versions are rejected before initialization", async (t) => {
  const dbPath = await createDatabasePath(t);
  const database = new DatabaseSync(dbPath);
  database.exec("PRAGMA user_version = 42;");
  database.close();

  assert.throws(() => new SQLiteRepository({ dbPath }), {
    name: "Error",
    message:
      "Unsupported SQLite schema version 42; expected a version from 0 to 6.",
  });
  const verificationDatabase = new DatabaseSync(dbPath);
  try {
    assert.equal(
      verificationDatabase.prepare("PRAGMA user_version").get().user_version,
      42,
    );
    assert.equal(
      verificationDatabase
        .prepare(
          "SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name = 'events'",
        )
        .get().count,
      0,
    );
  } finally {
    verificationDatabase.close();
  }
});

test("failed version 2 migration rolls back profile fields and sessions", async (t) => {
  const dbPath = await createDatabasePath(t);
  const before = await seedVersionOneData(dbPath);
  const database = new DatabaseSync(dbPath);
  const originalSchema = database
    .prepare(
      `
    SELECT type, name, sql
    FROM sqlite_master
    WHERE name NOT LIKE 'sqlite_%'
    ORDER BY type, name
  `,
    )
    .all();
  database.close();

  const originalExec = DatabaseSync.prototype.exec;
  DatabaseSync.prototype.exec = function (sql) {
    if (typeof sql === "string" && sql.includes("CREATE TABLE sessions")) {
      return originalExec.call(
        this,
        `${sql}\nSELECT * FROM injected_missing_table;`,
      );
    }
    return originalExec.call(this, sql);
  };
  try {
    assert.throws(
      () => new SQLiteRepository({ dbPath }),
      /no such table: injected_missing_table/i,
    );
  } finally {
    DatabaseSync.prototype.exec = originalExec;
  }

  const verificationDatabase = new DatabaseSync(dbPath);
  try {
    assert.equal(
      verificationDatabase.prepare("PRAGMA user_version").get().user_version,
      1,
    );
    assert.deepEqual(
      verificationDatabase
        .prepare(
          `
        SELECT type, name, sql
        FROM sqlite_master
        WHERE name NOT LIKE 'sqlite_%'
        ORDER BY type, name
      `,
        )
        .all(),
      originalSchema,
    );
    assert.equal(
      verificationDatabase
        .prepare("SELECT password_hash FROM users WHERE id = ?")
        .get(before.user.id).password_hash,
      before.user.passwordHash,
    );
    assert.equal(
      verificationDatabase
        .prepare("SELECT owner_id FROM events WHERE id = ?")
        .get(before.event.id).owner_id,
      before.user.id,
    );
  } finally {
    verificationDatabase.close();
  }

  const retryRepository = new SQLiteRepository({ dbPath });
  try {
    assert.equal(
      retryRepository.findUserById(before.user.id).email,
      before.user.email,
    );
    assert.deepEqual(retryRepository.getEvent(before.event.id), before.event);
    assert.deepEqual(
      retryRepository.getBooking(before.booking.reference),
      before.booking,
    );
  } finally {
    retryRepository.close();
  }
});

test("failed Build 5 migration rolls back its preceding DDL", async (t) => {
  const dbPath = await createDatabasePath(t);
  createBuild5Database(dbPath);
  const database = new DatabaseSync(dbPath);
  const originalSchema = database
    .prepare(
      `
    SELECT type, name, sql
    FROM sqlite_master
    WHERE name NOT LIKE 'sqlite_%'
    ORDER BY type, name
  `,
    )
    .all();
  database.close();

  const originalExec = DatabaseSync.prototype.exec;
  DatabaseSync.prototype.exec = function (sql) {
    if (typeof sql === "string" && sql.includes("CREATE TABLE users")) {
      return originalExec.call(
        this,
        `${sql}\nSELECT * FROM injected_missing_table;`,
      );
    }
    return originalExec.call(this, sql);
  };
  try {
    assert.throws(
      () => new SQLiteRepository({ dbPath }),
      /no such table: injected_missing_table/i,
    );
  } finally {
    DatabaseSync.prototype.exec = originalExec;
  }

  const verificationDatabase = new DatabaseSync(dbPath);
  try {
    assert.equal(
      verificationDatabase.prepare("PRAGMA user_version").get().user_version,
      0,
    );
    assert.equal(
      verificationDatabase
        .prepare(
          "SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name = 'users'",
        )
        .get().count,
      0,
    );
    assert.deepEqual(
      verificationDatabase
        .prepare(
          `
        SELECT type, name, sql
        FROM sqlite_master
        WHERE name NOT LIKE 'sqlite_%'
        ORDER BY type, name
      `,
        )
        .all(),
      originalSchema,
    );
    assert.equal(
      verificationDatabase
        .prepare("PRAGMA table_info(events)")
        .all()
        .some(({ name }) => name === "owner_id"),
      false,
    );
  } finally {
    verificationDatabase.close();
  }
});
test("Build 9 migration creates ticket storage and indexes", async (t) => {
  const dbPath = await createDatabasePath(t);
  const repository = new SQLiteRepository({ dbPath });

  try {
    const database = new DatabaseSync(dbPath);

    try {
      assert.equal(
        database.prepare("PRAGMA user_version").get().user_version,
        6,
      );

      const columns = database.prepare("PRAGMA table_info(tickets)").all();
      assert.deepEqual(
        columns.map(({ name }) => name),
        [
          "id",
          "booking_reference",
          "attendee_id",
          "event_id",
          "tier_id",
          "status",
          "issued_at",
          "checked_in_at",
        ],
      );

      const indexes = database
        .prepare("PRAGMA index_list(tickets)")
        .all()
        .map(({ name }) => name);

      assert.ok(indexes.includes("tickets_booking_reference_idx"));
      assert.ok(indexes.includes("tickets_attendee_id_idx"));
    } finally {
      database.close();
    }
  } finally {
    repository.close();
  }
});
