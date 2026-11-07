// Merge two already-sorted arrays, keeping the result in sorted order.
export function merge(left, right, compare) {
    const result = [];

    let i = 0;
    let j = 0;

    // Take the next smallest item from either array.
    while (i < left.length && j < right.length) {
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

// Sort an array by splitting it into halves, sorting each half, and merging them.
export function mergeSort(array, compare = (a, b) => a - b) {
    // Arrays with at most one item are already sorted.
    if (array.length <= 1) {
        return array;
    }

    const middle = Math.floor(array.length / 2);

    const left = mergeSort(array.slice(0, middle), compare);
    const right = mergeSort(array.slice(middle), compare);

    return merge(left, right, compare);
}

export default mergeSort;