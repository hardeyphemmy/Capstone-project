import test from "node:test";
import assert from "node:assert/strict";

import { createMemoryRepository } from "../src/repositories/memory.js";
import DomainError from "../src/domain/errors.js";

import {
    createEvent,
    addTicketTier,
    publishEvent,
    unpublishEvent,
    listEvents,
    searchAndSortEvents
} from "../src/services/eventService.js";

//create a fresh repository
function setup() {
    const repository = createMemoryRepository();
    return { repository };
}

//sample event details
const eventDetails = {
    title: "JavaScript Conference",
    description: "A developer conference",
    city: "Lagos",
    venue: "Tech hub",
    date: "2027-04-12"
};

// test event creation
test("creates an event successfully", async () => {
    const { repository } = setup();

    const event = await createEvent(repository, eventDetails);

    assert.equal(event.title, "JavaScript Conference");
    assert.equal(event.city, "Lagos");
    assert.equal(event.published, false);
});

//test invalid details
test("rejects an event without a title", async () => {
    const { repository } = setup();

    await assert.rejects(
        createEvent(repository, {
            ...eventDetails,
            title: ""
        }),
        error =>
            error instanceof DomainError && 
        error.code === "VALIDATION"
    );
});

//testticket tier creation
test("add a ticket tier to an event", async () => {
    const { repository } = setup();

    const event = await createEvent(repository, eventDetails);

    const tier = await addTicketTier(repository, event.id, {
        name: "Regular",
        price: 5000,
        capacity: 100
    });

    assert.equal(tier.name, "Regular");
    assert.equal(tier.price, 5000);
    assert.equal(tier.capacity, 100);
    assert.equal(tier.eventId, event.id);
});

//test inalid ticket tier
test("rejects a ticket tier with negative price", async () => {
    const { repository } = setup();

    const event = await createEvent(repository, eventDetails);

    await assert.rejects(
        addTicketTier(repository, event.id, {
            name: "Regular",
            price: -500,
            capacity: 100
        }),
        error =>
            error instanceof DomainError &&
        error.code === "VALIDATION"
    );
});

// test publishing
test("publishes an event with at least one ticket tier", async () => {
    const { repository } = setup();

    const event = await createEvent(repository, eventDetails);

    await addTicketTier(repository, event.id, {
        name: "Regular",
        price: 500,
        capacity: 100
    });

    const published = await publishEvent(repository, event.id);
    assert.equal(published.published, true);
    assert.equal(published.id, event.id);
});

//test publishing without a tier
test("rejects publishing without an event ticket tiers", async () => {
    const { repository } = setup();

    const event = await createEvent(repository, eventDetails);
    
    await assert.rejects(
        publishEvent(repository, event.id),
        error =>
            error instanceof DomainError &&
            error.code === "INVALID_STATE"
    );
});

// test unpublishing
test("unpublishes an event", async () => {
    const { repository } = setup();

    const event = await createEvent(repository, eventDetails);

    await addTicketTier(repository, event.id, {
        name: "Regular",
        price: 5000,
        capacity: 100
    });
    await publishEvent(repository, event.id);

    const unpublished = await unpublishEvent(repository, event.id);

    assert.equal(unpublished.published, false);
});

//test listing published events
test("list published event by default", async () => {
    const { repository } = setup();

    const event = await createEvent(repository, eventDetails);

    await addTicketTier(repository, event.id, {
        name: "Regular",
        price: 5000,
        capacity: 100
    });
    const events = await listEvents(repository);

    assert.equal(events.length, 0);

    await publishEvent(repository, event.id);

    const publishedEvents = await listEvents(repository);

    assert.equal(publishedEvents.length, 1);
    assert.equal(publishedEvents[0].tiers.length, 1);
});

//test searching
test("searches published events by city", async () => {
    const { repository } = setup();

    const event = await createEvent(repository, eventDetails);

    await addTicketTier(repository,event.id, {
        name: "Regular",
        price: 5000,
        capacity: 100
    });
    await publishEvent(repository, event.id);

    const results = await searchAndSortEvents(repository, 
        { city: "Lagos" },
        "date"
    );
    assert.equal(results.length, 1);
    assert.equal(results[0].city, "Lagos");

});
