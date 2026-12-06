import DomainError from "../domain/errors.js";
import { newId } from "../domain/ids.js";
import { searchEvents } from "../domain/eventSearch.js";

//validate an event date
function validateEventDate(date) {
    if (
        typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}(T.*)?$/.test(date)
    ) {
        throw new DomainError("Invalid event date", "VALIDATION");
    }

    const [year, month, day] = date.slice(0, 10)
    .split("-")
    .map(Number);

    const calendarDate = new Date(
        Date.UTC(year, month - 1, day)
    );

    if (
        calendarDate.getUTCFullYear() !== year ||
        calendarDate.getUTCMonth() !== month - 1 ||
        calendarDate.getUTCDate() !== day ||
        Number.isNaN(Date.parse(date))
    ) {
        throw new DomainError("Invalid event date", "VALIDATION");
    }

}
//create an event
export async function createEvent(repository, details) {
    if (
        !details || 
        typeof details.title !== "string" ||
        !details.title.trim() ||
        typeof details.city !== "string" ||
        !details.city.trim() ||
        typeof details.venue !== "string" ||
        !details.venue.trim()
    ) {
        throw new DomainError(
            "Event title, city, and venue are required",
            "VALIDATION"
        );
    }
    validateEventDate(details.date);

    const event = {
        id: newId(),
        title: details.title.trim(),
        description: details.description || "",
        city: details.city.trim(),
        venue: details.venue.trim(),
        date: details.date,
        published: false
    };
    return await repository.createEvent(event);
}

//add a ticket tier to an event
export async function addTicketTier(repository, eventId, details) {
    const event = await repository.findEventById(eventId);

    if (!event) {
        throw new DomainError("Event not found", "NOT_FOUND");
    }
    if (
        !details ||
        typeof details.name !== "string" ||
        !details.name.trim() ||
        !Number.isInteger(details.price) ||
        details.price < 0 ||
        !Number.isInteger(details.capacity) ||
        details.capacity < 1
    ) {
        throw new DomainError(
            "Invalid ticket tier details",
            "VALIDATION"
        );
    }

    const tier = {
        id: newId(),
        eventId,
        name: details.name.trim(),
        price: details.price,
        capacity: details.capacity,
        sold: 0
    };
    return await repository.createTier(tier);
}

//publish an event
export async function publishEvent(repository, eventId) {
    const event = await repository.findEventById(eventId);

    if (!event) {
        throw new DomainError("Event not Found", "NOT_FOUND");
    }
    const tier = await repository.findTiersByEventId(eventId);

    if (tier.length === 0) {
        throw new DomainError(
            "An event must have at least one ticket tier",
            "INVALID_STATE"
        );
    }
    event.published = true;

    return await repository.createEvent(event);
}

// unpublish an event
export async function unpublishEvent(repository, eventId) {
    const event = await repository.findEventById(eventId);

    if (!event) {
        throw new DomainError("Event not found", "NOT_FOUND");
    }

    event.published = false;

    return await repository.createEvent(event);
    
}

// Get event summaries, including ticket tier
export async function listEvents(repository, publishedOnly = true) {
    const events = await repository.findAllEvent();

    const summaries = [];

    for (const event of events) {
        if (publishedOnly && !event.published) {
            continue;
        }
        const tier = await repository.findTiersByEventId(event.id);

        summaries.push({
            id: event.id,
            title: event.title,
            description: event.description,
            city: event.city,
            venue: event.venue,
            date: event.date,
            published: event.published,
            tiers: tier.map(tier => ({
                id: tier.id,
                name: tier.name,
                price: tier.price,
                capacity: tier.capacity,
                sold: tier.sold,
                available: tier.capacity - tier.sold
            }))
        });
    }
    return summaries;
}

// search and sort event
export async function searchAndSortEvents(
    repository,
    criteria = [],
    sortBy = "date"
) {
    const summaries = await listEvents(repository, true);

    return searchEvents(summaries, criteria, sortBy);
    
}