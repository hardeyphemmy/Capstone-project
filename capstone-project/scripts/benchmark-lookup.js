const DATASET_SIZE = 30_000;
const LOOKUP_REPETITIONS = 2_000;

const bookings = Array.from({ length: DATASET_SIZE }, (_, index) => ({
  reference: `BOOKING-${index}`,
  value: index,
}));
const bookingsByReference = new Map(bookings.map((booking) => [booking.reference, booking]));
const targetReference = bookings[bookings.length - 1].reference;

let arrayChecksum = 0;
const arrayStart = process.hrtime.bigint();
for (let index = 0; index < LOOKUP_REPETITIONS; index += 1) {
  arrayChecksum += bookings.find((booking) => booking.reference === targetReference).value;
}
const arrayMilliseconds = Number(process.hrtime.bigint() - arrayStart) / 1e6;

let mapChecksum = 0;
const mapStart = process.hrtime.bigint();
for (let index = 0; index < LOOKUP_REPETITIONS; index += 1) {
  mapChecksum += bookingsByReference.get(targetReference).value;
}
const mapMilliseconds = Number(process.hrtime.bigint() - mapStart) / 1e6;

console.log(`Dataset: ${DATASET_SIZE.toLocaleString()} bookings`);
console.log(`Same target lookups per method: ${LOOKUP_REPETITIONS.toLocaleString()}`);
console.log(`Array.find: ${arrayMilliseconds.toFixed(2)} ms (checksum ${arrayChecksum})`);
console.log(`Map.get:    ${mapMilliseconds.toFixed(2)} ms (checksum ${mapChecksum})`);
console.log('Big O: Array.find is O(n) per lookup; Map lookup is expected O(1) on average.');
