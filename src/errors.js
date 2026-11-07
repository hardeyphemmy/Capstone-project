// Custom error type for application-specific failures.
class DomainError extends Error {
constructor(message, code) {
// Initialize the built-in Error message and stack.
super(message);


    // Set a recognizable error name and a machine-readable code.
    this.name = "DomainError";
    this.code = code;

    // Keep the stack trace focused on where this custom error was created.
    Error.captureStackTrace(this, this.constructor);
}


}

// Export the class as the default export.

export default DomainError;
