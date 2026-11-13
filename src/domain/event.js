import DomainError from "./errors.js";
import { newId } from "./ids.js";

// Create and validate an event object.
function createEventObject(details) {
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

    // Validate that the date is a real date.
    if (
        typeof details.date !== "string" ||
        Number.isNaN(Date.parse(details.date))
    ) {
        throw new DomainError("Invalid event date", "VALIDATION");
    }

    return {
        id: newId(),
        title: details.title.trim(),
        venue: details.venue.trim(),
        city: details.city.trim(),
        date: details.date,
        published: false,
        tiers: new Map()
    };
}

export { createEventObject };