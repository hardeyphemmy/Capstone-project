
import test from "node:test";
import assert from "node:assert/strict";

import DomainError from "../src/domain/errors.js";

import {
    filterEvents,
    sortEvents,
    searchEvents
} from "../src/domain/eventSearch.js";

// Sample events used by the tests.
const events = [
    {
        id: "EVT001",
        title: "Abuja Jazz Night",
        venue: "Abuja Conference Centre",
        city: "Abuja",
        date: "2026-12-05T17:00:00",
        tiers: [
            { price: 5000, capacity: 100, sold: 40 },
            { price: 15000, capacity: 20, sold: 10 }
        ]
    },
    {
        id: "EVT002",
        title: "Lagos Tech Meetup",
        venue: "Tech Hub",
        city: "Lagos",
        date: "2026-12-10",
        tiers: [
            { price: 10000, capacity: 50, sold: 50 }
        ]
    },
    {
        id: "EVT003",
        title: "Osogbo Music Festival",
        venue: "Osogbo City Hall",
        city: "Osogbo",
        date: "2026-12-15",
        tiers: [
            { price: 3000, capacity: 100, sold: 20 }
        ]
    },
    {
        id: "EVT004",
        title: "Community Gathering",
        venue: "Community Centre",
        city: "Lagos",
        date: "2026-12-20",
        tiers: []
    }
];

// ==========================================
// TEXT SEARCH TESTS
// ==========================================

test("search matches title without regard to case", () => {
    assert.deepEqual(
        filterEvents(events, { q: "JAZZ" }).map(e => e.id),
        ["EVT001"]
    );
});

test("search matches venue", () => {
    assert.deepEqual(
        filterEvents(events, { q: "tech hub" }).map(e => e.id),
        ["EVT002"]
    );
});

test("search with no matches returns an empty array", () => {
    assert.deepEqual(
        filterEvents(events, { q: "Football" }),
        []
    );
});

test("empty search returns all events", () => {
    assert.equal(
        filterEvents(events, {}).length,
        events.length
    );
});

// ==========================================
// CITY FILTER TESTS
// ==========================================

test("city filter ignores letter case", () => {
    assert.deepEqual(
        filterEvents(events, { city: "lagos" }).map(e => e.id),
        ["EVT002", "EVT004"]
    );
});

// ==========================================
// DATE FILTER TESTS
// ==========================================

test("date range includes its boundaries", () => {
    assert.deepEqual(
        filterEvents(events, {
            from: "2026-12-05",
            to: "2026-12-10"
        }).map(e => e.id),
        ["EVT001", "EVT002"]
    );
});

test("date-only end includes events later that day", () => {
    assert.deepEqual(
        filterEvents(events, {
            to: "2026-12-05"
        }).map(e => e.id),
        ["EVT001"]
    );
});

test("invalid date throws VALIDATION", () => {
    assert.throws(
        () => filterEvents(events, {
            from: "2026-02-30"
        }),
        error =>
            error instanceof DomainError &&
            error.code === "VALIDATION"
    );
});

// ==========================================
// PRICE FILTER TESTS
// ==========================================

test("maximum price uses the cheapest ticket tier", () => {
    assert.deepEqual(
        filterEvents(events, {
            maxPriceCents: 5000
        }).map(e => e.id),
        ["EVT001", "EVT003"]
    );
});

test("events without ticket tiers are excluded from price filtering", () => {
    assert.deepEqual(
        filterEvents(events, {
            maxPriceCents: 20000
        }).map(e => e.id),
        ["EVT001", "EVT002", "EVT003"]
    );
});

test("maximum price of zero is accepted", () => {
    const sample = [
        {
            id: "EVT005",
            title: "Free Event",
            tiers: [
                { price: 0, capacity: 10, sold: 0 }
            ]
        }
    ];

    assert.equal(
        filterEvents(sample, {
            maxPriceCents: 0
        }).length,
        1
    );
});

test("fractional maximum price throws VALIDATION", () => {
    assert.throws(
        () => filterEvents(events, {
            maxPriceCents: 500.5
        }),
        error => error.code === "VALIDATION"
    );
});

test("negative maximum price throws VALIDATION", () => {
    assert.throws(
        () => filterEvents(events, {
            maxPriceCents: -100
        }),
        error => error.code === "VALIDATION"
    );
});

// ==========================================
// AVAILABILITY FILTER TESTS
// ==========================================

test("onlyAvailable excludes sold-out events", () => {
    assert.deepEqual(
        filterEvents(events, {
            onlyAvailable: true
        }).map(e => e.id),
        ["EVT001", "EVT003"]
    );
});

test("sold-out events are excluded by availability filter", () => {
    const sample = [
        {
            id: "EVT006",
            title: "Sold Out Event",
            tiers: [
                { price: 5000, capacity: 10, sold: 10 }
            ]
        }
    ];

    assert.deepEqual(
        filterEvents(sample, {
            onlyAvailable: true
        }),
        []
    );
});

// ==========================================
// DATE SORTING TESTS
// ==========================================

test("sorts events by date", () => {
    assert.deepEqual(
        sortEvents(events, "date").map(e => e.id),
        ["EVT001", "EVT002", "EVT003", "EVT004"]
    );
});

test("date ties are resolved by title", () => {
    const sample = [
        {
            id: "EVT010",
            title: "Zulu Event",
            date: "2026-12-05",
            tiers: []
        },
        {
            id: "EVT011",
            title: "Alpha Event",
            date: "2026-12-05",
            tiers: []
        }
    ];

    assert.deepEqual(
        sortEvents(sample, "date").map(e => e.title),
        ["Alpha Event", "Zulu Event"]
    );
});

// ==========================================
// PRICE SORTING TESTS
// ==========================================

test("sorts events by cheapest ticket price", () => {
    assert.deepEqual(
        sortEvents(events, "price").map(e => e.id),
        ["EVT003", "EVT001", "EVT002", "EVT004"]
    );
});

test("price ties are resolved by title", () => {
    const sample = [
        {
            id: "EVT010",
            title: "Zulu Event",
            tiers: [
                { price: 5000, capacity: 10, sold: 0 }
            ]
        },
        {
            id: "EVT011",
            title: "Alpha Event",
            tiers: [
                { price: 5000, capacity: 10, sold: 0 }
            ]
        }
    ];

    assert.deepEqual(
        sortEvents(sample, "price").map(e => e.title),
        ["Alpha Event", "Zulu Event"]
    );
});

test("events without ticket tiers are sorted last by price", () => {
    assert.equal(
        sortEvents(events, "price").at(-1).id,
        "EVT004"
    );
});

// ==========================================
// AVAILABILITY SORTING TESTS
// ==========================================

test("sorts events by available tickets", () => {
    assert.deepEqual(
        sortEvents(events, "availability").map(e => e.id),
        ["EVT003", "EVT001", "EVT004", "EVT002"]
    );
});

// ==========================================
// TITLE AND ID TIE-BREAKING TESTS
// ==========================================

test("events with identical titles are sorted by ID", () => {
    const sample = [
        {
            id: "EVT003",
            title: "Music Festival",
            date: "2026-12-05",
            tiers: []
        },
        {
            id: "EVT001",
            title: "Music Festival",
            date: "2026-12-05",
            tiers: []
        },
        {
            id: "EVT002",
            title: "Music Festival",
            date: "2026-12-05",
            tiers: []
        }
    ];

    assert.deepEqual(
        sortEvents(sample, "date").map(e => e.id),
        ["EVT001", "EVT002", "EVT003"]
    );
});

// ==========================================
// COMBINED SEARCH TESTS
// ==========================================

test("searchEvents filters and sorts events", () => {
    assert.deepEqual(
        searchEvents(
            events,
            { city: "lagos" },
            "date"
        ).map(e => e.id),
        ["EVT002", "EVT004"]
    );
});

// ==========================================
// INVALID TICKET DATA TESTS
// ==========================================

test("invalid negative ticket price throws VALIDATION", () => {
    const sample = [
        {
            id: "EVT020",
            title: "Invalid Event",
            tiers: [
                { price: -500, capacity: 10, sold: 0 }
            ]
        }
    ];

    assert.throws(
        () => sortEvents(sample, "price"),
        error =>
            error instanceof DomainError &&
            error.code === "VALIDATION"
    );
});

test("negative tickets sold throws VALIDATION", () => {
    const sample = [
        {
            id: "EVT021",
            title: "Invalid Event",
            tiers: [
                { price: 5000, capacity: 10, sold: -1 }
            ]
        }
    ];

    assert.throws(
        () => sortEvents(sample, "availability"),
        error =>
            error instanceof DomainError &&
            error.code === "VALIDATION"
    );
});

test("sold tickets exceeding capacity throws VALIDATION", () => {
    const sample = [
        {
            id: "EVT022",
            title: "Invalid Event",
            tiers: [
                { price: 5000, capacity: 10, sold: 12 }
            ]
        }
    ];

    assert.throws(
        () => sortEvents(sample, "availability"),
        error =>
            error instanceof DomainError &&
            error.code === "VALIDATION"
    );
});

// ==========================================
// SORTING VALIDATION TESTS
// ==========================================

test("unknown sorting option throws VALIDATION", () => {
    assert.throws(
        () => sortEvents(events, "popularity"),
        error =>
            error instanceof DomainError &&
            error.code === "VALIDATION"
    );
});

// ==========================================
// ORIGINAL ARRAY / MUTATION TESTS
// ==========================================

test("filtering does not mutate original events", () => {
    const original = structuredClone(events);

    filterEvents(events, { city: "lagos" });

    assert.deepEqual(events, original);
});

test("sorting does not mutate original events", () => {
    const original = structuredClone(events);

    sortEvents(events, "price");

    assert.deepEqual(events, original);
});

// ==========================================
// EMPTY ARRAY TEST
// ==========================================

test("empty event list returns an empty array", () => {
    assert.deepEqual(
        searchEvents([], {}, "date"),
        []
    );
});

test("directly validates ticket availability", () => {
    const sample = {
        tiers: [
            { price: 5000, capacity: 10, sold: 12 }
        ]
    };

    assert.throws(
        () => sortEvents([sample], "availability"),
        error => {
            console.log("Error received:", error.code);
            return error instanceof DomainError &&
                error.code === "VALIDATION";
        }
    );
});