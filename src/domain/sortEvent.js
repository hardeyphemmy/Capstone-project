const mergeSort = require("./mergeSort");

// Sort events from earliest to latest date.
const sortedByDate = mergeSort(events, (a, b) =>
    a.date.localeCompare(b.date)
);

// Sort events from lowest to highest price.
const sortedByPrice = mergeSort(events, (a, b) =>
    a.price - b.price
);

// Sort events by available capacity, from most available to least.
const sortedByAvailability = mergeSort(events, (a, b) =>
    (b.capacity - b.booked) - (a.capacity - a.booked)
);