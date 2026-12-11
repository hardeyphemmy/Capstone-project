'use strict';

import test from 'node:test';
import assert from 'node:assert/strict';
import {
     searchEvents, 
     filterEventsByDateRange, 
     filterEventsByPrice, 
      } from '../src/domain/search.js';
import mergeSort from '../src/domain/mergeSort.js';

const events = [
    { title: 'Jazz Night', description: 'Live music', date: '2026-06-10', price: 25 },
    { title: 'Tech Meetup', description: 'JavaScript talks', date: '2026-06-12', price: 0 },
    { title: 'Art Fair', description: 'Local artists', date: '2026-06-15', price: 10 },
];

// Search matches titles without regard to letter case.
test("search is case-insensitive", () => {
    assert.deepEqual(searchEvents(events, 'JAZZ'), [events[0]]);
});
// Search matches descriptions wiwthout regard to letter case.
test("search  check descriptions", () => {
    const events = [
        {
            title: "Osogbo music festival",
            venue: "City Stadium",
            description: "Jazz performances.",
        }
    ];
    
    const result = searchEvents(events, "jazz");

    assert.equal(result.length, 1);
    assert.equal(result[0].title, "Osogbo music festival");
});

test("missing description is safe", () => {
    assert.deepEqual(searchEvents([{ title: 'No description' }], 'description'), [{ title: 'No description' }]);
});
// Both the start and end of each filter range are included.
test("date bounds are inclusive", () => {
    assert.deepEqual(filterEventsByDateRange(events, '2026-06-12', '2026-06-15'), [events[1], events[2]]);
});
test("price bounds are inclusive", () => {
    assert.deepEqual(filterEventsByPrice(events, 0, 10), [events[1], events[2]]);
});
// Merge sort orders values and returns a new array without mutating its input.
test("merge sort works correctly", () => {
    assert.deepEqual(mergeSort([4, 1, 3, 1], (a, b) => a - b), [1, 1, 3, 4]);
});

test("merge sort does not mutate the original array", () => {
    const original = [3, 1, 2];
    mergeSort(original, (a, b) => a - b);
    assert.deepEqual(original, [3, 1, 2]);
});

console.log('All event utility tests passed.');
