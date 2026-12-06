import test from "node:test";

import assert from "node:assert/strict";

import { createMemoryRepository } from "../src/repositories/memory.js";
import { createEvent, addTicketTier, publishEvent } from "../src/services/eventService.js";
import { createBooking } from "../src/services/bookingService.js";
import { cancelBooking } from "../src/services/bookingService.js";
import { getBookingByReference } from "../src/services/bookingService.js";
import { payBooking } from "../src/services/bookingService.js";


test("creates a booking and updates ticket invemtory", async () => {
    //Arrange: prepare the repository
    const repository = createMemoryRepository();

    //create an event
    const event = await createEvent(repository, {
        title: "JavaScript Training",
        city: "Osogbo",
        venue: "Training Hall",
        date: "2027-01-01"
    });
    //create a ticket tier
    const tier = await addTicketTier(repository, event.id, {
        name: "Regular",
        price: 500000,
        capacity: 20
    });
    //publish the event
    await publishEvent(repository,event.id);

    //create a booking
    const booking = await createBooking(repository, {
        eventId: event.id,
        tierId: tier.id,
        userId: "user001",
        quantity: 2
    });
    //assert check booking details
    assert.equal(booking.status, "pending");
    assert.equal(booking.quantity, 2);
    assert.equal(booking.totalCents, 1000000);

    // assert check inventory
    const updatedTier = await repository.findTierById(tier.id);
    assert.equal(updatedTier.sold, 2)
})

test("rejects a booking when requested tickets exceed available capacity", async () => {
    const repository = createMemoryRepository();

    const event = await createEvent(repository, {
        title: "JavaScript Training",
        city: "Osogbo",
        venue: "Training Hall",
        date: "2027-01-01"
    });
    const tier = await addTicketTier(repository, event.id, {
        name: "Regular",
        price: 500000,
        capacity: 5
    });
    await publishEvent(repository, event.id);

    await assert.rejects(
        createBooking(repository, {
            eventId: event.id,
            tierId: tier.id,
            userId: "user0001",
            quantity: 6
        }),
        {
            code: "SOLD_OUT"
        }
    );
    const unchangedTier = await repository.findTierById(tier.id);
    assert.equal(unchangedTier.sold, 0);
});

test("cancels a pending booking and returns tickets to inventory", async () => {
    const repository = createMemoryRepository();

    const event = await createEvent(repository, {
        title: "JavaScript Training",
        city: "Osogbo",
        venue: "Training hall",
        date: "2027-01-01"
    });
    const tier = await addTicketTier(repository, event.id, {
        name: "Regular",
        price: 500000,
        capacity: 10
    });
    await publishEvent(repository,event.id);

    const booking = await createBooking(repository, {
        eventId: event.id,
        tierId: tier.id,
        userId: "user001",
        quantity: 3
    });

    const cancelledBooking = await cancelBooking(
        repository,
        booking.reference,
        "user001"
    );
    assert.equal(cancelledBooking.status, "cancelled");

    const updatedTier = await repository.findTierById(tier.id);

    assert.equal(updatedTier.sold, 0)

})

test("prevents another user from cancelling a booking", async () => {
    const repository = createMemoryRepository();

    const event = await createEvent(repository, {
        title: "JavaScript Training",
        city: "Osogbo",
        venue: "Training Hall",
        date: "2027-01-01"
    });
    const tier = await addTicketTier(repository, event.id, {
        name: "Regular",
        price: 500000,
        capacity: 10
    });
    await publishEvent(repository, event.id);

    const booking = await createBooking(repository, {
        eventId: event.id,
        tierId: tier.id,
        userId: "user001",
        quantity: 2
    });
    await assert.rejects(
        cancelBooking(
            repository,
            booking.reference,
            "paul001"
        ), {
            code: "FORBIDDEN"
        }
    );
    const unchangedBooking = await repository.findBookingByReference(
        booking.reference
    );
    const unchangedTier = await repository.findTierById(tier.id);

    assert.equal(unchangedBooking.status, "pending");
    assert.equal(unchangedTier.sold, 2)
});
test("retrieve booking by its reference ", async () => {
    const repository = createMemoryRepository();

    const event = await createEvent(repository, {
        title: "JavaScript Training",
        city: "Osogbo",
        venue: "Training Hall",
        date: "2027-01-01"
    });

    const tier = await addTicketTier(repository, event.id, {
        name: "Regular",
        price: 500000,
        capacity: 10
    });

    await publishEvent(repository, event.id);

    const booking = await createBooking(repository, {
        eventId: event.id,
        tierId: tier.id,
        userId: "David001",
        quantity: 2
    });
    const foundBooking = await getBookingByReference(repository,
        booking.reference
    );
    assert.equal(foundBooking.reference, booking.reference);
    assert.equal(foundBooking.userId, "David001");
    assert.equal(foundBooking.quantity, 2);
});

test("rejects booking quantites outside normal range", async () => {
    const repository = createMemoryRepository();

    const event = await createEvent(repository, {
        title: "JavaScript Training",
        city: "Osogbo",
        venue: "Training Hall",
        date: "2027-01-01"
    });
    const tier = await addTicketTier(repository, event.id, {
        name: "Regular",
        price: 500000,
        capacity: 20
    });
    await publishEvent(repository, event.id);

    for (const quantity of [0, -2, 11]) {
        await assert.rejects(
            createBooking(repository, {
                eventId: event.id,
                tierId: tier.id,
                userId: "David001",
                quantity
            }),
            {
                code: "VALIDATION"
            }
        );
    }
    const unchangedTier = await repository.findTierById(tier.id);

    assert.equal(unchangedTier.sold, 0)
});
//reject booking for unpublished
test("rejects booking for an unpublished event", async () => {
    const repository = createMemoryRepository();

    const event = await createEvent(repository, {
        title: "JavaScript Training",
        city: "Osogbo",
        venue: "Training Hall",
        date: "2027-01-01"
    });
    const tier = await addTicketTier(repository, event.id, {
        name: "Regular",
        price: 500000,
        capacity: 10
    });
    
    await assert.rejects(
        createBooking(repository, {
            eventId: event.id,
            tierId: tier.id,
            userId: "David001",
            quantity: 2
        }),
        {
            code: "INVALID_STATE"
        }
    );
    const unchangedTier = await repository.findTierById(tier.id);

    assert.equal(unchangedTier.sold, 0);

});
//rejects invalid event ot ticket tier
test("rejects invalid booking event and ticket tier that dosent exist", async () => {
    const repository = createMemoryRepository();

    const event = await createEvent(repository, {
        title: "JavaScript Training",
        city: "Osogbo",
        venue: "Training Hall",
        date: "2027-01-01"
    });
    const tier = await addTicketTier(repository, event.id, {
        name: "Regular",
        price: 500000,
        capacity: 20
    });
    await publishEvent(repository, event.id);

    await assert.rejects(
        createBooking(repository, {
            eventId: event.id,
            tierId: "non-existing-tier",
            userId: "David",
            quantity: 2
        }),
        {
            code: "NOT_FOUND"
        }
    );
});
//reject repeat cancellation
test("rejects cancellation of an already cancelled booking", async () => {
    const repository = createMemoryRepository();

     const event = await createEvent(repository, {
        title: "JavaScript Training",
        city: "Osogbo",
        venue: "Training Hall",
        date: "2027-01-01"
    });
    const tier = await addTicketTier(repository, event.id, {
        name: "Regular",
        price: 500000,
        capacity: 20
    });
    await publishEvent(repository, event.id);

    const booking = await createBooking(repository, {
        eventId: event.id,
        tierId: tier.id,
        userId: "David001",
        quantity: 2
    });

    await cancelBooking(repository, booking.reference, "David001");

    await assert.rejects(
        cancelBooking(repository, booking.reference, "David001"),
        {
            code: "INVALID_TRANSITION"
        }
    );
    const updaedTier = await repository.findTierById(tier.id);

    assert.equal(updaedTier.sold, 0);

});
//reject non existing booking reference
test("rejects lookup for a non-existing booking reference", async () => {
    const repository = createMemoryRepository();

    await assert.rejects(
        getBookingByReference(repository, "UNKNOWN1"),
        {
            code: "NOT_FOUND"
        }
    );
});
//reject booking when event is not in existence
test("rejects booking when the event does not exist", async () => {
    const repository = createMemoryRepository();
    
    await assert.rejects(
        createBooking(repository, {
            eventId: "UNKNOWN-EVENT",
            tierId: "UNKNOWN TIER",
            userId: "David001",
            quantity: 1
        }),
        {
            code: "NOT_FOUND"
        }
    );
});
// reject booking when event exist but unpublished
test("rejects booking when there is an event but it is unpublished", async () => {
    const repository = createMemoryRepository();

    const event = await createEvent(repository, {
        title: "Tech Conference",
        city: "Osogbo",
        venue: "Main Hall",
        date: "2027-01-01"
    });

    const tier = await addTicketTier(repository, event.id, {
        name: "Regular",
        price: 500000,
        capacity: 20
    });

    await assert.rejects(
        createBooking(repository, {
            eventId: event.id,
            tierId: tier.id,
            userId: "David001",
            quantity: 1
        }),
        {
            code: "INVALID_STATE"
        }
    );
});
//reject booking ticket belonging to another event
test("rejects booking when the ticket tier belongs to another event", async () => {
    const repository = createMemoryRepository();

    const event1 = await createEvent(repository, {
        title: "Tech Conference",
        city: "Osogbo",
        venue: "Main Hall",
        date: "2027-01-01"
    });

    const event2 = await createEvent(repository, {
        title: "Business Summit",
        city: "Lagos",
        venue: "Conference Centre",
        date: "2027-02-01"
    });

    await addTicketTier(repository, event1.id, {
        name: "Regular",
        price: 500000,
        capacity: 20
    });
    const tier = await addTicketTier(repository, event2.id, {
        name: "Regular",
        price: 500000,
        capacity: 20
    }) ;

    await publishEvent(repository, event1.id);
    await publishEvent(repository, event2.id);

    await assert.rejects(
        createBooking(repository, {
            eventId: event1.id,
            tierId: tier.id,
            userId: "David001",
            quantity: 1
        }),
        {
            code: "NOT_FOUND"
        }
    );
});
//reject booking when ticket inventory is invalid
test("rejects booking when ticket inventory is invalid", async () => {
    const repository = createMemoryRepository();

    const event = await createEvent(repository, {
        title: "Tech Conference",
        city: "Osogbo",
        venue: "Main Hall",
        date: "2027-01-01"
    });

    const tier = await addTicketTier(repository, event.id, {
        name: "Regular",
        price: 500000,
        capacity: 10
    });

    await publishEvent(repository, event.id);

    await repository.createTier({
        ...tier,
        sold: 11
    });

    await assert.rejects(
        createBooking(repository, {
            eventId: event.id,
            tierId: tier.id,
            userId: "David001",
            quantity: 1
        }),
        {
            code: "INVALID_STATE"
        }
    );
});
//reject booking with invalid ticket price
test("rejects booking when ticket price is invalid", async () => {
    const repository = createMemoryRepository();

    const event = await createEvent(repository, {
        title: "Tech Conference",
        city: "Osogbo",
        venue: "Main Hall",
        date: "2027-01-01"
    });

    const tier = await addTicketTier(repository, event.id, {
        name: "Regular",
        price: 500000,
        capacity: 10
    });

    await publishEvent(repository, event.id);

    await repository.createTier({
        ...tier,
        price: 1000.6
    });

    await assert.rejects(
        createBooking(repository, {
            eventId: event.id,
            tierId: tier.id,
            userId: "David001",
            quantity: 1
        }),
        {
            code: "VALIDATION"
        }
    );
});
//rejects booking beyond integer limit
test("rejects booking when the total exceeds the safe integer limit", async () => {
    const repository = createMemoryRepository();

    const event = await createEvent(repository, {
        title: "Tech Conference",
        city: "Osogbo",
        venue: "Main Hall",
        date: "2027-01-01"
    });

    const tier = await addTicketTier(repository, event.id, {
        name: "Regular",
        price: Number.MAX_SAFE_INTEGER,
        capacity: 10
    });

    await publishEvent(repository, event.id);

    await assert.rejects(
        createBooking(repository, {
            eventId: event.id,
            tierId: tier.id,
            userId: "David001",
            quantity: 2
        }),
        {
            code: "VALIDATION"
        }
    );
});
test("does not change inventory when booking fails", async () => {
    const repository = createMemoryRepository();

    const event = await createEvent(repository, {
        title: "Tech Conference",
        city: "Osogbo",
        venue: "Main Hall",
        date: "2027-01-01"
    });

    const tier = await addTicketTier(repository, event.id, {
        name: "Regular",
        price: 500000,
        capacity: 5
    });

    await publishEvent(repository, event.id);

    const originalTier = await repository.findTierById(tier.id);

    await assert.rejects(
        createBooking(repository, {
            eventId: event.id,
            tierId: tier.id,
            userId: "David001",
            quantity: 6
        }),
        {
            code: "SOLD_OUT"
        }
    );

    const updatedTier = await repository.findTierById(tier.id);

    assert.equal(updatedTier.sold, originalTier.sold);
    assert.equal(updatedTier.capacity, originalTier.capacity);
});
test("updates inventory correctly after a successful booking", async () => {
    const repository = createMemoryRepository();

    const event = await createEvent(repository, {
        title: "Tech Conference",
        city: "Osogbo",
        venue: "Main Hall",
        date: "2027-01-01"
    });

    const tier = await addTicketTier(repository, event.id, {
        name: "Regular",
        price: 500000,
        capacity: 10
    });

    await publishEvent(repository, event.id);

    await createBooking(repository, {
        eventId: event.id,
        tierId: tier.id,
        userId: "David001",
        quantity: 3
    });

    const updatedTier = await repository.findTierById(tier.id);

    assert.equal(updatedTier.sold, 3);
    assert.equal(updatedTier.capacity - updatedTier.sold, 7);
});
test("rejects cancellation of a paid booking", async () => {
    const repository = createMemoryRepository();

    const event = await createEvent(repository, {
        title: "Tech Conference",
        city: "Osogbo",
        venue: "Main Hall",
        date: "2027-01-01"
    });

    const tier = await addTicketTier(repository, event.id, {
        name: "Regular",
        price: 500000,
        capacity: 10
    });

    await publishEvent(repository, event.id);

    const booking = await createBooking(repository, {
        eventId: event.id,
        tierId: tier.id,
        userId: "David001",
        quantity: 1
    });

    // Simulate a paid booking
    booking.status = "paid";

    await repository.createBooking(booking);

    await assert.rejects(
        cancelBooking(repository, booking.reference, "David001"),
        {
            code: "INVALID_TRANSITION"
        }
    );
});
test("does not restore inventory twice when a booking is cancelled twice", async () => {
    const repository = createMemoryRepository();

    const event = await createEvent(repository, {
        title: "Tech Conference",
        city: "Osogbo",
        venue: "Main Hall",
        date: "2027-01-01"
    });

    const tier = await addTicketTier(repository, event.id, {
        name: "Regular",
        price: 500000,
        capacity: 10
    });

    await publishEvent(repository, event.id);

    const booking = await createBooking(repository, {
        eventId: event.id,
        tierId: tier.id,
        userId: "David001",
        quantity: 2
    });

    await cancelBooking(repository, booking.reference, "David001");

    const updatedTier = await repository.findTierById(tier.id);

    await assert.rejects(
        cancelBooking(repository, booking.reference, "David001"),
        {
            code: "INVALID_TRANSITION"
        }
    );

    const finalTier = await repository.findTierById(tier.id);

    assert.equal(updatedTier.sold, 0);
    assert.equal(finalTier.sold, 0);
});
//test successful payment
test("successfully pays for a pending booking", async () => {
    const repository =  createMemoryRepository();

    const event = await createEvent(repository, {
        title: "Tech conference",
        city: "Osogbo",
        venue: "Main Hall",
        date: "2027-01-01"
    });
    const tier = await addTicketTier(repository, event.id, {
        name: "Regular",
        price: 500000,
        capacity: 10
    });
    await publishEvent(repository, event.id);

    const booking = await createBooking(repository, {
        eventId: event.id,
        tierId: tier.id,
        userId: "David001",
        quantity: 1
    });
    const paidBooking = await payBooking(
        repository, booking.reference, "David001"
    );

    assert.equal(paidBooking.status, "paid");
    assert.equal(paidBooking.reference, booking.reference);
});
//rejects 
test("keeps booking pending when payment is declined", async () => {
    const repository = createMemoryRepository();

    const event = await createEvent(repository, {
        title: "Tech Conference",
        city: "Osogbo",
        venue: "Main Hall",
        date: "2027-01-01"
    });

    const tier = await addTicketTier(repository, event.id, {
        name: "Regular",
        price: 500000,
        capacity: 10
    });

    await publishEvent(repository, event.id);

    const booking = await createBooking(repository, {
        eventId: event.id,
        tierId: tier.id,
        userId: "David001",
        quantity: 1
    });

    await assert.rejects(
        payBooking(repository, booking.reference, "David001", {
            decline: true
        }),
        {
            code: "PAYMENT_DECLINED"
        }
    );

    const unchangedBooking = await repository.findBookingByReference(
        booking.reference
    );

    assert.equal(unchangedBooking.status, "pending");
});
//prevent payment by another user
test("prevents another user from paying for a booking", async () => {
    const repository = createMemoryRepository();

    const event = await createEvent(repository, {
        title: "Tech Conference",
        city: "Osogbo",
        venue: "Main Hall",
        date: "2027-01-01"
    });

    const tier = await addTicketTier(repository, event.id, {
        name: "Regular",
        price: 500000,
        capacity: 10
    });

    await publishEvent(repository, event.id);

    const booking = await createBooking(repository, {
        eventId: event.id,
        tierId: tier.id,
        userId: "David001",
        quantity: 1
    });

    await assert.rejects(
        payBooking(repository, booking.reference, "user"),
        {
            code: "FORBIDDEN"
        }
    );

    const unchangedBooking = await repository.findBookingByReference(
        booking.reference
    );

    assert.equal(unchangedBooking.status, "pending");
});
//prevent payment for cancelled booking
test("prevents payment for a cancelled booking", async () => {
    const repository = createMemoryRepository();

    const event = await createEvent(repository, {
        title: "Tech Conference",
        city: "Osogbo",
        venue: "Main Hall",
        date: "2027-01-01"
    });

    const tier = await addTicketTier(repository, event.id, {
        name: "Regular",
        price: 500000,
        capacity: 10
    });

    await publishEvent(repository, event.id);

    const booking = await createBooking(repository, {
        eventId: event.id,
        tierId: tier.id,
        userId: "David001",
        quantity: 1
    });

    await cancelBooking(repository, booking.reference, "David001");

    await assert.rejects(
        payBooking(repository, booking.reference, "David001"),
        {
            code: "INVALID_TRANSITION"
        }
    );
});