 Event Booking System – Architecture Documentation

1. Introduction

The Event Booking System is a terminal-based event management and booking application being developed with JavaScript and Node.js.

The system is designed to manage events, ticket tiers, bookings, ticket availability and booking status transitions.

Build 3 introduces a backend HTTP API using Node.js's native `node:http` module without Express.

2. System Architecture and Layers

The application follows a layered architecture. Each layer has a specific responsibility.

Responsibilities of Each Layer

| Layer | Responsibility |
|---|---|
| Routes | Receives HTTP requests and delegates work to services. |
| Services | Coordinates application operations and business rules. |
| Domain | Contains core business rules and validation. |
| Repositories | Handles data access and retrieval. |
| Data Store | Stores application data. |

 ### System Layers Diagram

```mermaid
flowchart TD
    A[Client] --> B[Routes]
    B --> C[Services]
    C --> D[Domain]
    C --> E[Repositories]
    E --> F[Data Store]
```

 Layering Rules

- Routes must not contain business rules or access data directly.
- Services coordinate domain rules and repositories.
- Domain logic must not depend on HTTP or external I/O.
- Repositories handle data access without making business decisions.
- The data store must not call higher application layers.

 3. Data Model

The application uses four main entities.

 USERS

Stores information about people using the system.

Attributes:
- id
- name
- email
- role

 EVENTS

Stores event information.

Attributes:
- id
- organizer_id
- title
- city
- venue
- starts_at
- status

 TICKET_TIERS

Stores ticket categories and their prices and capacities.

Attributes:
- id
- event_id
- name
- price_cents
- capacity
- sold

 BOOKINGS

Stores attendee booking information.

Attributes:
- id
- user_id
- tier_id
- reference
- quantity
- amount_cents
- status
- created_at

 Data Model Diagram

```mermaid
erDiagram
    USERS ||--o{ EVENTS : organizes
    USERS ||--o{ BOOKINGS : makes
    EVENTS ||--o{ TICKET_TIERS : offers
    TICKET_TIERS ||--o{ BOOKINGS : contains

    USERS {
        string id PK
        string name
        string email
        string role
    }

    EVENTS {
        string id PK
        string organizer_id FK
        string title
        string city
        string venue
        datetime starts_at
        string status
    }

    TICKET_TIERS {
        string id PK
        string event_id FK
        string name
        int price_cents
        int capacity
        int sold
    }

    BOOKINGS {
        string id PK
        string user_id FK
        string tier_id FK
        string reference
        int quantity
        int amount_cents
        string status
        datetime created_at
    }
```

4. Booking Lifecycle

A booking moves through different states during its lifecycle.

 Booking States

| State | Description |
|---|---|
| pending | Booking has been created but not yet paid. |
| paid | Payment has been completed. |
| cancelled | Booking has been cancelled. |
| refunded | Payment has been refunded. |
| checked_in | Attendee has checked in at the event. |

 Allowed State Transitions

- pending → paid
- pending → cancelled
- paid → checked_in
- paid → refunded
- paid → cancelled

Cancelled, refunded and checked_in are final states.

 Booking Lifecycle Diagram

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> paid
    pending --> cancelled
    paid --> checked_in
    paid --> refunded
    paid --> cancelled
    cancelled --> [*]
    refunded --> [*]
    checked_in --> [*]
```

Any transition not explicitly allowed must be rejected with a `DomainError` using the code `INVALID_TRANSITION`.

5. HTTP API Architecture

The HTTP server uses Node.js's native HTTP module.

The application includes:

- GET `/health` – checks server availability.
- A custom router for matching HTTP methods and paths.
- JSON request-body parsing.
- Standardised JSON error responses.
- Static-file serving from the `public` directory.
- HTTP 404 responses for unknown routes.
- HTTP 400 responses for malformed JSON.

 Standard Error Response


{
  "error": {
    "code": "NOT_FOUND",
    "message": "Route not found"
  }
}


6. Technology Stack

- JavaScript
- Node.js
- Native Node.js HTTP module
- Node.js File System and Path modules
- Mermaid for architecture diagrams
- Node.js built-in testing framework (`node:test`)

No external HTTP framework is required.