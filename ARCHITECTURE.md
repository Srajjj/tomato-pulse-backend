# Tomato Pulse Backend — Architecture

## 1. Overview

Tomato Pulse is a food-order management and delivery dispatch backend built using Node.js and Express.

It uses PostgreSQL for persistent data, Redis for caching and event publishing, and Socket.IO for real-time communication.

## 2. High-Level Architecture

```text
                 CLIENT APPLICATIONS
                (Customer / Rider)
                         |
                         v
                  Express Server
                         |
          +--------------+--------------+
          |              |              |
          v              v              v
     Auth Routes     Order Routes   Rider Routes
          |              |              |
          +--------------+--------------+
                         |
                         v
                  Service Layer
                         |
              +----------+----------+
              |                     |
              v                     v
       PostgreSQL Database       Redis
       (Persistent Data)     (Cache / Events)
              |
              v
       Payment and Dispatch
           Processing
              |
              v
       Socket.IO Real-Time
           Notifications
```

## 3. Main Components

### Express Server

`src/server.js`

- Initializes the Express application.
- Configures middleware and API rate limiting.
- Mounts authentication, order, rider, payment and support routes.
- Initializes Socket.IO for real-time communication.
- Starts the application server.

### Authentication

`src/routes/auth.js`

- Handles user registration and login.
- Uses bcryptjs for password hashing.
- Uses JWT for authentication.

`src/middleware/auth.js`

- Validates authentication tokens.
- Applies role-based access control.
- Checks resource ownership where required.

### Order Management

`src/routes/orders.js`

- Handles order creation and retrieval.
- Supports idempotency for order creation.
- Manages order status updates.
- Provides order tracking and history functionality.

### Rider Management

`src/routes/riders.js`

- Updates rider location.
- Retrieves rider status.
- Fetches pending delivery offers.
- Handles rider acceptance of delivery offers.
- Publishes location and assignment events.

### Payment Processing

`src/routes/payments.js`

- Receives payment webhooks.
- Verifies HMAC SHA-256 signatures.
- Validates payment information.
- Updates payment and order records after successful verification.
- Initiates delivery dispatch.

### Dispatch Service

`src/services/dispatchService.js`

- Finds eligible delivery riders.
- Considers rider availability, capacity and location.
- Creates time-limited delivery offers.
- Supports delivery assignment and retry handling.

### Offer Expiry Worker

`src/offerExpiryWorker.js`

- Periodically checks expired delivery offers.
- Marks expired offers.
- Triggers dispatch retry processing where applicable.

### Customer Support

`src/routes/support.js`

`src/services/supportService.js`

- Provides order-related support functionality.
- Uses backend data to answer supported order queries.
- Includes order tracking and delay-analysis tools.

## 4. Data Storage

### PostgreSQL

PostgreSQL is the primary persistent database.

It stores application data such as:

- User and rider information.
- Orders and order statuses.
- Payment records.
- Delivery offers.
- Rider location records.

### Redis

Redis is used for:

- Temporary rider location caching.
- Location cache expiration.
- Publishing rider location events.
- Publishing order assignment events.

## 5. Payment-to-Dispatch Workflow

1. Customer submits an order.
2. Backend creates the order.
3. Payment webhook is received.
4. Webhook signature and payment details are verified.
5. Payment is marked successful and the order is confirmed.
6. Dispatch service searches for an eligible rider.
7. A delivery offer is created with an expiry time.
8. Rider retrieves and accepts the offer.
9. The order is assigned to the rider.
10. Socket.IO and Redis publish relevant events.

## 6. Real-Time Tracking Workflow

1. Rider sends latitude and longitude to the location endpoint.
2. Backend updates the rider's last-seen timestamp.
3. Location is stored in PostgreSQL.
4. Latest location is cached in Redis with a temporary expiry.
5. Location updates are published through Redis.
6. Socket.IO sends updates to the corresponding order room.

## 7. Security and Reliability

- JWT-based authentication.
- Password hashing with bcryptjs.
- Role-based access control.
- Resource ownership validation.
- HMAC webhook signature verification.
- API rate limiting.
- Helmet security headers.
- Database transactions for critical delivery-offer acceptance operations.
- Idempotency support for order creation.

## 8. Technology Stack

| Layer | Technology |
|---|---|
| Runtime | Node.js |
| Backend Framework | Express.js |
| Database | PostgreSQL |
| Cache and Messaging | Redis |
| Real-Time Communication | Socket.IO |
| Authentication | JWT |
| Password Security | bcryptjs |
| API Security | Helmet, express-rate-limit |

## 9. Integration Testing

The dispatch integration test is available at:

`scripts/test-dispatch.js`

It validates order creation, payment webhook verification, duplicate webhook rejection, rider offer creation and rider acceptance.
