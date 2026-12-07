const DATASET_SIZE = 30_000;
const LOOKUP_REPETITIONS = 2_000;
const WARMUP_ROUNDS = 2;
const MEASUREMENT_ROUNDS = 6;

const bookings = Array.from({ length: DATASET_SIZE }, (_, index) => ({
  reference: `BOOKING-${index}`,
  value: index,
}));
const bookingsByReference = new Map(bookings.map((booking) => [booking.reference, booking]));
const targetReference = bookings[bookings.length - 1].reference;

function measure(lookup) {
  let checksum = 0;
  const start = process.hrtime.bigint();
  for (let index = 0; index < LOOKUP_REPETITIONS; index += 1) {
    checksum += lookup().value;
  }
  return {
    milliseconds: Number(process.hrtime.bigint() - start) / 1e6,
    checksum,
  };
}

const lookups = {
  'Array.find': () => bookings.find((booking) => booking.reference === targetReference),
  'Map.get': () => bookingsByReference.get(targetReference),
};
const samples = { 'Array.find': [], 'Map.get': [] };
let finalChecksums;

function runRound(round, collect) {
  const order = round % 2 === 0 ? ['Array.find', 'Map.get'] : ['Map.get', 'Array.find'];
  for (const name of order) {
    const result = measure(lookups[name]);
    if (collect) samples[name].push(result.milliseconds);
    finalChecksums = { ...finalChecksums, [name]: result.checksum };
  }
}

for (let round = 0; round < WARMUP_ROUNDS; round += 1) {
 runRound(round, false);
}
for (let round = 0; round < MEASUREMENT_ROUNDS; round += 1) {
 runRound(round + WARMUP_ROUNDS, true);
}

function median(values) {
  const ordered = [...values].sort((left, right) => left - right);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2 === 0
    ? (ordered[middle - 1] + ordered[middle]) / 2
    : ordered[middle];
}

console.log(`Dataset: ${DATASET_SIZE.toLocaleString()} bookings`);
console.log(`Same target lookups per method: ${LOOKUP_REPETITIONS.toLocaleString()}`);
console.log(`Warm-up rounds: ${WARMUP_ROUNDS}; measurement rounds: ${MEASUREMENT_ROUNDS}`);
console.log('Map construction is excluded; these timings compare lookup cost only.');
for (const name of ['Array.find', 'Map.get']) {
  console.log(
    `${name} median: ${median(samples[name]).toFixed(2)} ms `
    + `(last checksum ${finalChecksums[name]})`,
  );
}
console.log('Big O: Array.find is O(n) per lookup; Map lookup is expected O(1) on average.');
