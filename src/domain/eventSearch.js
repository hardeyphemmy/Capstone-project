import DomainError from "./errors.js";
import mergeSort from "./mergeSort.js";

// Convert a date into a timestamp.
// Invalid dates produce a VALIDATION error.
function getDateTimestamp(date, fieldName = "date") {
    if (
        typeof date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}(T.*)?$/.test(date)
    )  {
        throw new DomainError(
            `Invalid ${fieldName}`,
            "VALIDATION"
        );
    }

    const datePart = date.slice(0, 10);
    const [year, month, day] = datePart.split("-").map(Number);

    const calenderDate = new Date(Date.UTC(year, month - 1, day));

    if (
        calenderDate.getUTCFullYear() !== year ||
        calenderDate.getUTCMonth() !== month - 1 ||
        calenderDate.getUTCDate() !== day
    ) {
        throw new DomainError(
            `Invalid ${fieldName}`,
            "VALIDATION"
        );
    }

    const timestamp = date.length === 10
        ? calenderDate.getTime()
        : Date.parse(date); 

    if (Number.isNaN(timestamp)) {
        throw new DomainError(
            `Invalid ${fieldName}`,
            "VALIDATION"
        );
    }
    return timestamp;
}

// Get the cheapest ticket price for an event.
function getCheapestPrice(event) {
    if (!Array.isArray(event.tiers)) {
        throw new DomainError(
            "invalid ticket tiers",
            "VALIDATION"
        );
    }

    if (event.tiers.length === 0) {
        return null;
    }

    let cheapest = Infinity;

    for (const tier of event.tiers) {
        if (!Number.isInteger(tier.price) || tier.price < 0) {
            throw new DomainError(
                "Invalid ticket price",
                "VALIDATION"
            );
        }

        if (tier.price < cheapest) {
            cheapest = tier.price;
        }
    }

    return cheapest;
}

// Calculate the total number of available tickets.
function getAvailableTickets(event) {
    if (!Array.isArray(event.tiers)) {
        throw new DomainError(
            "invalid ticket tiers",
            "VALIDATION"
        );
    }

    let total = 0;

    for (const tier of event.tiers) {

        if (
            !Number.isInteger(tier.capacity) || tier.capacity < 1 ||
            !Number.isInteger(tier.sold) || tier.sold < 0 ||
            tier.sold > tier.capacity
        ) {
            throw new DomainError(
                "Invalid ticket availability",
                "VALIDATION"
            );
        }

        total += tier.capacity - tier.sold;
    }

    return total;
}

// Filter events using the supplied criteria.
function filterEvents(summaries, {
    q,
    city,
    from,
    to,
    maxPriceCents,
    onlyAvailable
} = {}) {
    if (!Array.isArray(summaries)) {
        throw new DomainError(
            "Events must be an array",
            "VALIDATION"
        );
    }

    let fromTimestamp = null;
    let toTimestamp = null;

    if (from !== undefined && from !== null && from !== "") {
        fromTimestamp = getDateTimestamp(from, "start date");
    }

    if (to !== undefined && to !== null && to !== "") {
        toTimestamp = getDateTimestamp(to, "end date");

        // A date-only end date includes the entire day.
        if (/^\d{4}-\d{2}-\d{2}$/.test(to)) {
            toTimestamp += 24 * 60 * 60 * 1000 - 1;
        }
    }

    if (
        maxPriceCents !== undefined &&
        (!Number.isInteger(maxPriceCents) || maxPriceCents < 0)
    ) {
        throw new DomainError(
            "Maximum price must be a non-negative whole number",
            "VALIDATION"
        );
    }

    const searchText = String(q ?? "").trim().toLowerCase();
    const searchCity = String(city ?? "").trim().toLowerCase();

    return summaries.filter(event => {
        // Search title and venue.
        if (searchText) {
            const title = String(event.title ?? "").toLowerCase();
            const venue = String(event.venue ?? "").toLowerCase();

            if (
                !title.includes(searchText) &&
                !venue.includes(searchText)
            ) {
                return false;
            }
        }

        // Filter by city.
        if (
            searchCity &&
            String(event.city ?? "").toLowerCase() !== searchCity
        ) {
            return false;
        }

        // Filter by date range.
        if (fromTimestamp !== null || toTimestamp !== null) {
            const eventTimestamp = getDateTimestamp(event.date);

            if (
                fromTimestamp !== null &&
                eventTimestamp < fromTimestamp
            ) {
                return false;
            }

            if (
                toTimestamp !== null &&
                eventTimestamp > toTimestamp
            ) {
                return false;
            }
        }

        // Filter by cheapest ticket price.
        if (maxPriceCents !== undefined) {
            const cheapest = getCheapestPrice(event);

            // Events without ticket tiers are excluded.
            if (cheapest === null || cheapest > maxPriceCents) {
                return false;
            }
        }

        // Show only events with available tickets.
        if (onlyAvailable === true) {
            if (getAvailableTickets(event) === 0) {
                return false;
            }
        }

        return true;
    });
}

// Compare event titles alphabetically, then IDs.
function compareTitleAndId(a, b) {
    const titleComparison = String(a.title ?? "").localeCompare(
        String(b.title ?? "")
    );

    if (titleComparison !== 0) {
        return titleComparison;
    }

    return String(a.id ?? "").localeCompare(String(b.id ?? ""));
}

// Sort events using the requested sorting option.
function sortEvents(summaries, sortBy) {
    if (!Array.isArray(summaries)) {
        throw new DomainError(
            "Events must be an array",
            "VALIDATION"
        );
    }

    if (!["date", "price", "availability"].includes(sortBy)) {
        throw new DomainError(
            "Unknown sorting option",
            "VALIDATION"
        );
    }

    // Validate every event before sorting.
// This is important because mergeSort does not compare
// elements when the array contains only one event.

for (const event of summaries) {
    if (sortBy === "date") {
        getDateTimestamp(event.date);
    }

    if (sortBy === "price") {
        getCheapestPrice(event);
    }

    if (sortBy === "availability") {
        getAvailableTickets(event);
    }
}

    function compare(a, b) {
        let result = 0;

        if (sortBy === "date") {
            const dateA = getDateTimestamp(a.date);
            const dateB = getDateTimestamp(b.date);

            const dayA = new Date(dateA).toISOString().slice(0, 10);
            const dayB = new Date(dateB).toISOString().slice(0, 10);

            result = dayA.localeCompare(dayB);
            
        }

        if (sortBy === "price") {
            const priceA = getCheapestPrice(a);
            const priceB = getCheapestPrice(b);

            // Events without tiers come last.
            if (priceA === null && priceB !== null) return 1;
            if (priceA !== null && priceB === null) return -1;

            if (priceA !== null && priceB !== null) {
                result = priceA - priceB;
            }
        }

        if (sortBy === "availability") {
            result =
                getAvailableTickets(b) -
                getAvailableTickets(a);
        }

        // Resolve ties alphabetically by title, then ID.
        if (result === 0) {
            result = compareTitleAndId(a, b);
        }

        return result;
    }

    return mergeSort(summaries, compare);
}

// Filter first, then sort.
function searchEvents(summaries, criteria = {}, sortBy = "date") {
    const filtered = filterEvents(summaries, criteria);

    return sortEvents(filtered, sortBy);
}

export {
    filterEvents,
    sortEvents,
    searchEvents
};
