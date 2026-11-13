// Merge two already-sorted arrays, keeping the result in sorted order.
export function merge(left, right, compare) {
    const result = [];

    let i = 0;
    let j = 0;

    // Take the next smallest item from either array.
    while (i < left.length && j < right.length) {
        // <= preserves stability when two items are equal.
        if (compare(left[i], right[j]) <= 0) {
            result.push(left[i]);
            i++;
        } else {
            result.push(right[j]);
            j++;
        }
    }

    // Add any items remaining in either array.
    return result.concat(left.slice(i), right.slice(j));
}

// Sort an array using the merge sort algorithm.
export function mergeSort(array, compare = (a, b) => a - b) {

    // Return a new array when there are zero or one items.
    if (array.length <= 1) {
        return [...array];
    }

    const middle = Math.floor(array.length / 2);

    // Divide the array into two halves.
    const left = mergeSort(array.slice(0, middle), compare);
    const right = mergeSort(array.slice(middle), compare);

    // Merge the sorted halves.
    const result = [];
    let i = 0;
    let j = 0;

    while (i < left.length && j < right.length) {
        if (compare(left[i], right[j]) <= 0) {
            result.push(left[i]);
            i++;
        } else {
            result.push(right[j]);
            j++;
        }
    }

    return result.concat(left.slice(i), right.slice(j));
}

export default mergeSort;

