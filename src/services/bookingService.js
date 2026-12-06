import DomainError from "../domain/errors.js";

import { newId, newReference } from "../domain/ids.js";

import { transitionBooking } from "../domain/bookingStateMachine.js";

import { charge } from "../lib/mockPaymentGateway.js";

//creating a new booking
export async function createBooking(repository, details) {
    //validate booking details
    if (
        !details ||
        typeof details.eventId !== "string" ||
        !details.eventId.trim() ||
        typeof details.tierId !== "string" ||
        !details.tierId.trim() ||
        typeof details.userId !== "string" ||
        !details.userId.trim() ||
        !Number.isInteger(details.quantity) ||
        details.quantity < 1 ||
        details.quantity > 10

    ) {
        throw new DomainError(
            "Invalid booking details",
            "VALIDATION"
        );
    }
    //FIND THE EVENT
    const event = await repository.findEventById(details.eventId);

    if (!event) {
        throw new DomainError(
            "Event not found",
            "NOT_FOUND"
        );
    }

    //Only publish event can receive booking
    if (!event.published) {
        throw new DomainError(
            "This event is not published",
            "INVALID_STATE"
        );
    }
    //find the ticket tier
    const tier = await repository.findTierById(details.tierId);

    if (!tier || tier.eventId !==event.id) {
        throw new DomainError(
            "Ticket tier not found for this event",
            "NOT_FOUND"
        );
    }
    //CHECK TICKET INVENTORY
    if (
        !Number.isInteger(tier.capacity) ||
        !Number.isInteger(tier.sold) ||
        tier.capacity < 1 ||
        tier.sold < 0 ||
        tier.sold > tier.capacity
    ) {
        throw new DomainError(
            "Invalid ticket inventory",
            "INVALID_STATE"
        );
    }
    const available = tier.capacity - tier.sold;

    if (details.quantity > available) {
        throw new DomainError(
            "Not enough ticket available",
            "SOLD_OUT"
        );
    }
    //validate ticket price (whole cent)
    if (!Number.isSafeInteger(tier.price) || tier.price < 0) {
        throw new DomainError(
            "Invalid ticket price",
            "VALIDATION"
        );
    }
    const totalCents = tier.price * details.quantity;

    if (!Number.isSafeInteger(totalCents)) {
        throw new DomainError(
            "Booking total is too large",
            "VALIDATION"
        );
    }
    //create the booking
    const booking = {
        id: newId(),
        reference: newReference(),
        eventId: event.id,
        tierId: tier.id,
        userId: details.userId.trim(),
        quantity: details.quantity,
        unitPriceCents: tier.price,
        totalCents,
        status: "pending",
        createdAt: new Date().toISOString()
    };
    //update the inventory
    const updatedTier = {
        ...tier,
        sold: tier.sold + details.quantity
    };
    await repository.createTier(updatedTier);

    //save the booking
    return await repository.createBooking(booking);
}
//pay for a booking
export async function payBooking(repository, reference, userId, paymentDetails = {}) {
    //find booking
    const booking = await repository.findBookingByReference(reference);

    if(!booking) {
        throw new DomainError(
            "Booking not found",
            "NOT_FOUND"
        );
    }
    //VERIFY BOOKING OWNERSHIP
    if (booking.userId !== userId) {
        throw new DomainError(
            "You can't pay for another user",
            "FORBIDDEN"
        );
    }
    if (booking.status !== "pending") {
        throw new DomainError(
            "Only pending booking can can be paid",
            "INVALID_TRANSITION"
        );
    }
    //process mock payment
    const payment = await charge(paymentDetails);

    //rejects a declined payment without changing booking
    if (!payment.success) {
        throw new DomainError(
            "payment was declined",
            "PAYMENT_DECLINED"
        );
    }
    //update booking status
    const updateBooking = {...booking};

    transitionBooking(updateBooking, "paid");
    //save updated booking
    return await repository.createBooking(updateBooking);

}

//cancel a booking
export async function cancelBooking(repository, reference, userId) {

    //find booking using its reference
    const booking = await repository.findBookingByReference(reference);

    if (!booking) {
        throw new DomainError(
            "Booking not found",
            "NOT_FOUND"
        );
    }
    //only those booked can cancel it
    if (booking.userId !== userId) {
        throw new DomainError(
            "You cannot cancel another user's booking",
            "FORBIDDEN"
        );
    }
    if (booking.status !== "pending") {
        throw new DomainError(
            "Only unpaid bookings can be cancelled",
            "INVALID_TRANSITION"
        );
    }
    //only pending booking can be canceled
    const updatedBooking = {
        ...booking
    };
    transitionBooking(updatedBooking, "cancelled");

    // find the ticket tier
    const tier = await repository.findTierById(booking.tierId);

    if (!tier || tier.sold < booking.quantity) {
        throw new DomainError(
            "Invalid ticket inventory",
            "INVALID_STATE"
        );
    }
    
    //return cancelled tickets to inventory
    const updatedTier = {
        ...tier,
        sold: tier.sold - booking.quantity
    };
    await repository.createTier(updatedTier);

    //save the canceled booking
    return await repository.createBooking(updatedBooking);
}

//find a booking using its reference
export async function getBookingByReference(repository, reference) {

    if (typeof reference !== "string" || !reference.trim()) {
        throw new DomainError(
            "Booking reference is required",
            "VALIDATION"
        );
    }
    const booking = await repository.findBookingByReference(
        reference.trim()
    );
    if (!booking) {
        throw new DomainError(
            "Booking not found",
            "NOT_FOUND"
        );
    }
    return booking;
}
