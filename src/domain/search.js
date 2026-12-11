'use strict';

/** Search events by title or description, ignoring letter case. */
export function searchEvents(events, keyword) {
const searchText = String(keyword ?? '').toLowerCase();


return events.filter(event =>
    String(event.title ?? '').toLowerCase().includes(searchText) ||
    String(event.description ?? '').toLowerCase().includes(searchText)
);


}

/** Filter events by an inclusive date range. */
export function filterEventsByDateRange(events, startDate, endDate) {
return events.filter(event =>
event.date >= startDate && event.date <= endDate
);
}

/** Filter events by an inclusive price range. */
export function filterEventsByPrice(events, minPrice, maxPrice) {
return events.filter(event =>
event.price >= minPrice && event.price <= maxPrice
);
}


/** Merges two sorted arrays into one sorted array, preserving equal-item order. */
export function merge(left, right, compare) {
    const result = [];
    let i = 0;
    let j = 0;

    while (i < left.length && j < right.length) {
        if (compare(left[i], right[j]) <= 0) {
            result.push(left[i++]);
        } else {
            result.push(right[j++]);
        }
    }

    return result.concat(left.slice(i), right.slice(j));
}

/** Returns a sorted copy of array using compare(a, b), which returns negative, zero, or positive. */
export function mergeSort(array, compare) {
    if (array.length <= 1) return array;

    const middle = Math.floor(array.length / 2);
    const left = mergeSort(array.slice(0, middle), compare);
    const right = mergeSort(array.slice(middle), compare);
    return merge(left, right, compare);
}

export default { searchEvents, filterEventsByDateRange, filterEventsByPrice, mergeSort };
