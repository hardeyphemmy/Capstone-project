import crypto from "node:crypto";

// Generate a unique ID
function newId() {
    return crypto.randomUUID();
}

// Generate a short, readable booking reference
function newReference() {
    const characters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    const bytes = crypto.randomBytes(8);

    let reference = "";

    for (let i = 0; i < 8; i++) {
        reference += characters[bytes[i] % characters.length];
    }

    return reference;
}

export { newId, newReference } ;