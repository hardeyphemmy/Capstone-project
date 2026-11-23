// Custom error type for application-specific failures.
export class DomainError extends Error {
    constructor(message, code = "VALIDATION") {
        super(message);

        this.name = "DomainError";
        this.code = code;

        Error.captureStackTrace(this, this.constructor);
    }
}

export default DomainError;