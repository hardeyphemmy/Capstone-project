# AI Assistance Log

## Project: Event Booking System
## Build: 2 – Search, Sorting and Automated Testing

### 1. AI Assistance: Event Creation and Validation (S02)

**Prompt:**  
Help implement event creation with validation. An organizer should be able to create an event with a title, city, venue and valid date. New events should remain unpublished drafts.

**AI Output:**  
Provided guidance on validating event details, generating unique event IDs, creating event objects and storing them in a Map.

**What was wrong or needed improvement:**  
Date validation needed to ensure that the supplied calendar date was a real date, not just a string matching the expected format.

**Changes I made:**  
Implemented validation for required event details and real calendar dates. New events are saved with `published: false` and an empty ticket-tier Map.

---

### 2. AI Assistance: Ticket Tier Creation (S03)

**Prompt:**  
Help implement ticket-tier creation with price and capacity validation.

**AI Output:**  
Provided guidance on checking event existence, validating ticket-tier details and creating ticket-tier objects.

**What was wrong or needed improvement:**  
The implementation needed to reject invalid prices, non-integer capacities and capacities below one.

**Changes I made:**  
Added validation for ticket-tier names, whole-number prices and positive integer capacities. New tiers start with zero tickets sold.

---

### 3. AI Assistance: Event Publishing and Unpublishing (S04)

**Prompt:**  
Help implement functions that allow organizers to publish and unpublish events.

**AI Output:**  
Provided guidance on `publishEvent()`, `unpublishEvent()` and `listEventSummaries()`.

**What was wrong or needed improvement:**  
An event without ticket tiers must not be published. Unpublished events must also be excluded from the public event listing.

**Changes I made:**  
Implemented publishing and unpublishing functions. Added an `INVALID_STATE` error when an event has no ticket tiers. Updated event summaries to hide unpublished events by default.

---

### 4. AI Assistance: Event Search, Filtering and Sorting (S05)

**Prompt:**  
Help implement event searching, filtering and sorting using a stable merge sort algorithm without modifying the original event list.

**AI Output:**  
Provided guidance on text search, city filtering, date-range filtering, maximum ticket-price filtering, availability filtering and sorting by date, price and availability.

**What was wrong or needed improvement:**  
The date validation and date sorting logic needed additional checks. Same-day events also needed to follow the title-order acceptance criterion.

**Changes I made:**  
Implemented `filterEvents()`, `sortEvents()` and `searchEvents()`. Used my own stable merge sort implementation. Added validation for invalid dates and prices, and ensured that sorting returns a new array without changing the original list.

---

### 5. AI Assistance: Ticket Booking and Capacity Validation (S06)

**Prompt:**  
Help implement ticket booking with quantity validation, capacity checks and booking-price calculation.

**AI Output:**  
Provided guidance on validating booking quantities, checking available tickets and ensuring failed bookings do not change inventory.

**What was wrong or needed improvement:**  
The booking object initially did not contain the expected total price property. The failed booking test also needed to verify that inventory and booking records remained unchanged.

**Changes I made:**  
Added `totalPriceKobo` to the booking object. Ensured that available ticket inventory is updated only after validation succeeds. Added tests for invalid quantities, sold-out events and failed bookings that must not modify inventory.

---

### 6. AI Assistance: Automated Testing (S16)

**Prompt:**  
Help write automated tests using Node.js built-in `node:test` and `node:assert/strict`.

**AI Output:**  
Provided examples of testing successful operations, validation errors, edge cases and expected application behaviour.

**What was wrong or needed improvement:**  
Some tests initially failed because of incorrect import paths, missing properties and syntax errors.

**Changes I made:**  
Corrected import paths, fixed the booking total price property and resolved syntax errors. Added automated tests for event creation, ticket tiers, publishing, searching, sorting and booking.

---

## Build 2 Reflection

During Build 2, I learned how to:

1. Validate user input before saving data.
2. Create and manage events and ticket tiers using JavaScript Maps.
3. Publish and unpublish events.
4. Search and filter events using multiple criteria.
5. Implement a stable merge sort algorithm.
6. Understand why sorting should not mutate the original array.
7. Write automated tests using Node.js `node:test`.
8. Test error handling and edge cases.
9. Protect ticket inventory when a booking fails.

**Testing:** `npm test`

**Final test result:** To be updated after running the complete test suite.

**Personal responsibility:** I reviewed the AI-generated suggestions, corrected errors and tested the implementation to understand how the code works.

# AI Usage Log – Build 3

## 1. AI Tools Used

- ChatGPT (OpenAI)

## 2. Areas Where AI Assisted

ChatGPT was used as a learning and development assistant throughout Build 3.

The areas of assistance included:

- Planning and understanding the system architecture.
- Understanding the responsibilities of the different application layers.
- Explaining Node.js HTTP server implementation.
- Understanding HTTP requests, responses, routing and URL parameters.
- Implementing and understanding JSON request-body parsing.
- Understanding error handling and HTTP status codes.
- Debugging static-file serving and file-path issues.
- Writing, reviewing and troubleshooting automated tests.
- Understanding booking-state transitions and their validation.

## 3. Implementation

The following components were implemented during Build 3:

- **Native HTTP Server:** Created an HTTP server using Node.js `node:http` without Express.
- **Router:** Implemented a small router to handle HTTP methods and application routes.
- **Health Endpoint:** Created a `/health` endpoint that returns a JSON response indicating that the server is operational.
- **JSON Parser:** Implemented request-body reading and JSON parsing, including handling malformed JSON.
- **Error Handling:** Implemented a consistent JSON error-response structure containing an error code and message.
- **Static File Serving:** Implemented the serving of HTML, CSS and JavaScript files from the `public` directory.
- **Booking State Machine:** Implemented booking-state transition rules to control valid and invalid booking-status changes.
- **Automated Testing:** Created and executed automated tests using Node.js's built-in testing framework.

## 4. Challenges Encountered

Several challenges were encountered during development:

1. **Port Conflict:** The server could not start because port 3000 was already in use by another Node.js process.
2. **Incorrect Method Names:** Typographical errors occurred when using Node.js path methods, including `startsWith()` and `extname()`.
3. **Static File Path Issues:** The server initially could not locate `index.html` because of an incorrect file path.
4. **Malformed JSON Handling:** The application initially returned HTTP 404 instead of HTTP 400 when malformed JSON was submitted to an unregistered API route.
5. **Static File and API Routing:** Requests to unknown API routes were incorrectly treated as static file requests, resulting in HTTP 500 errors.

## 5. Resolutions

The challenges were resolved through debugging, testing and code corrections.

- **Port Conflict:** Used PowerShell commands to identify the Node.js process occupying port 3000 and stopped the existing process before restarting the application.
- **Incorrect Method Names:** Corrected the method names to `startsWith()` and `extname()`.
- **Static File Path Issues:** Reviewed the project directory structure and corrected the static-file path handling.
- **Malformed JSON Handling:** Adjusted the request-processing order so that malformed JSON is detected before an unmatched route returns a 404 response.
- **Static File and API Routing:** Modified the routing logic to prevent `/api/` requests from being treated as static-file requests.

The application was subsequently tested to verify the health endpoint, malformed JSON handling, unknown API routes and static-file serving.

## 6. Learning Outcomes

Through this development process, I improved my understanding of:

- Building HTTP servers using Node.js's native HTTP module.
- Understanding the request-response cycle.
- Creating routes and handling HTTP methods.
- Reading and parsing JSON request bodies.
- Handling application errors and HTTP status codes.
- Serving static files using Node.js file-system and path modules.
- Understanding file paths and directory structures.
- Implementing booking-state transition rules.
- Writing and executing automated tests with `node:test`.
- Debugging Node.js applications using terminal error messages.

## 7. Reflection

Using ChatGPT helped me understand unfamiliar programming concepts and troubleshoot implementation problems. However, I also had to examine the code, apply corrections, execute commands and test the application to understand how the different components worked.

One important lesson from Build 3 was that understanding error messages is an essential programming skill. Rather than simply changing code whenever an error appeared, I learned to investigate the cause, identify the affected component, make corrections and test the result.

The experience improved my confidence in building and debugging backend applications with Node.js.

# AI Usage Log – Build 4

## Build 4 – In-Memory REST API

### 1. AI Tools Used

- ChatGPT (OpenAI)

### 2. Areas Where AI Assisted

ChatGPT was used as a learning and development assistant during Build 4.

The areas of assistance included:

- Understanding REST API architecture and HTTP methods.
- Building an API using Node.js's native `node:http` module.
- Connecting HTTP routes to application services.
- Implementing event and ticket-tier API operations.
- Implementing booking creation, payment and cancellation operations.
- Understanding request bodies, URL parameters and JSON responses.
- Connecting the in-memory repository to application services.
- Implementing consistent error responses and HTTP status codes.
- Writing and troubleshooting automated tests.

### 3. Implementation

The following components were developed during Build 4:

- **Native HTTP API:** Used Node.js `node:http` rather than Express.
- **Application Routing:** Connected event and booking routes to their respective services.
- **Event Operations:** Implemented API operations for event creation, ticket-tier creation, publishing and event listing.
- **Booking Operations:** Implemented booking creation and booking-related operations.
- **Payment and Cancellation:** Connected booking payment and cancellation operations to the service layer.
- **In-Memory Repository:** Used JavaScript Maps to store events, ticket tiers and bookings while the server runs.
- **Error Handling:** Returned structured JSON errors containing an error code and message.
- **Automated Testing:** Added service-level tests using Node.js's built-in `node:test` framework.

### 4. Challenges Encountered

During implementation, I encountered challenges involving:

1. Connecting the HTTP application to the correct routes and services.
2. Ensuring request data was passed correctly from routes to services.
3. Handling invalid requests and returning appropriate HTTP status codes.
4. Managing booking operations and preventing invalid booking-state transitions.
5. Testing the API and troubleshooting errors during implementation.

### 5. Resolutions and Improvements

I worked through these issues by:

- Reviewing the application structure and correcting route connections.
- Checking how request data moved between the HTTP layer and service layer.
- Improving error handling and JSON responses.
- Using the booking state machine to control valid status transitions.
- Running automated tests and correcting implementation errors.

### 6. Learning Outcomes

Build 4 improved my understanding of:

- REST API design and implementation.
- HTTP methods and status codes.
- The request-response cycle.
- Node.js's native HTTP module.
- Separation of routes, services and repositories.
- In-memory data storage using Maps.
- Booking-state management.
- API error handling.
- Automated service testing.

### 7. Reflection

Build 4 has helped me understand how the domain logic developed in earlier builds could be exposed through an HTTP API.

I learned that separating routes, services and repositories makes an application easier to understand, test and maintain. I also gained practical experience troubleshooting API requests and connecting different application components.

ChatGPT provided explanations and implementation guidance, but I remained responsible for reviewing the code, correcting issues and testing the application.

### 8. Testing

**Test command:** `npm test`

**Final test result:** To be updated after running the complete test suite.

**Personal responsibility:** I reviewed the AI-assisted implementation, made corrections and tested the application to improve my understanding of the code.