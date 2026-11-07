'use strict';

import { performance } from 'node:perf_hooks';

// Set the size of the sample dataset.
const TOTAL_BOOKINGS = 100000;

// Store the same bookings in an array and a map for comparison.
const bookingsArray = [];
const bookingsMap = new Map();

// Generate sample bookings and add each one to both data structures.
for (let i = 1; i <= TOTAL_BOOKINGS; i++) {
    const booking = {
        reference: `BOOK${i}`,
        attendee: `Attendee ${i}`,
        tickets: 2
    };

    bookingsArray.push(booking);
    bookingsMap.set(booking.reference, booking);
}

// Search for the last booking so Array.find() checks every item.
const targetReference = `BOOK${TOTAL_BOOKINGS}`;

// Measure how long Array.find() takes to locate the booking.
const arrayStart = performance.now();

const arrayResult = bookingsArray.find(
    booking => booking.reference === targetReference
);

const arrayEnd = performance.now();

// Measure how long Map.get() takes to retrieve the booking by key.
const mapStart = performance.now();

const mapResult = bookingsMap.get(targetReference);

const mapEnd = performance.now();

// Print the dataset size and lookup results for both methods.
console.log('Total bookings:', TOTAL_BOOKINGS);

console.log('\nArray.find():');
console.log('Found:', arrayResult.reference);
console.log('Time:', (arrayEnd - arrayStart).toFixed(4), 'ms');

console.log('\nMap.get():');
console.log('Found:', mapResult.reference);
console.log('Time:', (mapEnd - mapStart).toFixed(4), 'ms');