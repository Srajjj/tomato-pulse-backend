# Tomato Pulse Backend

An intelligent food-order dispatch and real-time delivery tracking backend built with Node.js, Express.js, PostgreSQL, Redis and Socket.IO.

## Features

- Customer and rider authentication using JWT.
- Password hashing using bcrypt.
- Order creation with idempotency support.
- Order status management and order tracking.
- Secure payment webhook verification using HMAC SHA-256.
- Automatic rider assignment based on availability and location.
- Time-limited delivery offers and rider acceptance.
- Live rider location updates.
- Real-time order events using Socket.IO.
- Redis-based location caching and event publishing.
- Customer support endpoints for order-related queries.
- API rate limiting and HTTP security headers.

## Tech Stack

- Node.js
- Express.js
- PostgreSQL (Neon compatible)
- Upstash Redis
- Socket.IO
- JWT
- bcryptjs
- express-rate-limit
- Helmet

## Project Structure

```text
tomato-pulse-backend/
├── scripts/
│   └── test-dispatch.js
├── src/
│   ├── middleware/
│   ├── routes/
│   │   ├── auth.js
│   │   ├── orders.js
│   │   ├── riders.js
│   │   ├── payments.js
│   │   └── support.js
│   ├── services/
│   │   ├── dispatchService.js
│   │   └── supportService.js
│   ├── db.js
│   ├── redis.js
│   ├── menu.js
│   ├── offerExpiryWorker.js
│   └── server.js
├── .env.example
├── package.json
└── README.md
```

## Prerequisites

- Node.js (LTS recommended)
- npm
- PostgreSQL database
- Upstash Redis account

## Installation

Clone the repository:

```bash
git clone https://github.com/Srajjj/tomato-pulse-backend.git
cd tomato-pulse-backend
```

Install dependencies:

```bash
npm install
```

## Environment Configuration

Create a `.env` file in the project root using `.env.example`:

```env
DATABASE_URL=your_postgresql_connection_string
UPSTASH_REDIS_REST_URL=your_upstash_redis_rest_url
UPSTASH_REDIS_REST_TOKEN=your_upstash_redis_rest_token
JWT_SECRET=your_strong_jwt_secret
```

Replace the placeholder values with your own credentials.

Never commit your actual `.env` file or expose database, Redis or JWT credentials.

## Running the Application

Start the server:

```bash
npm start
```

Start in development mode:

```bash
npm run dev
```

The server uses port 3000 by default, unless configured otherwise.

## API Routes

The API is organized under the following route prefixes:

| Module | Route Prefix | Description |
|---|---|---|
| Authentication | `/api/auth` | User registration and login |
| Orders | `/api/orders` | Order creation, management and tracking |
| Riders | `/api/riders` | Rider location, status and delivery offers |
| Payments | `/api/payments` | Payment webhook processing |
| Support | `/api/support` | Order-related customer support |

### Important Endpoints

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/auth/register` | Register an account |
| POST | `/api/auth/login` | Login |
| GET | `/api/orders` | Get orders |
| POST | `/api/orders` | Create an order |
| GET | `/api/orders/:id` | Get order details |
| PATCH | `/api/orders/:id/status` | Update order status |
| GET | `/api/orders/:id/track` | Track an order |
| POST | `/api/riders/:id/location` | Update rider location |
| GET | `/api/riders/:id/status` | Get rider online status |
| GET | `/api/riders/:id/offers` | Get pending delivery offers |
| POST | `/api/riders/:id/offers/:offerId/accept` | Accept a delivery offer |
| POST | `/api/payments/webhook` | Process payment webhook |
| POST | `/api/support/ask` | Ask an order-related support question |

Protected endpoints require a JWT access token:

```http
Authorization: Bearer YOUR_JWT_TOKEN
```

Some endpoints also require specific user roles and ownership.

## Payment and Dispatch Flow

1. A customer creates an order.
2. The payment provider sends a signed webhook.
3. The backend verifies the webhook signature and payment details.
4. The order is confirmed after successful payment verification.
5. The dispatch service selects an eligible rider.
6. A time-limited delivery offer is created.
7. The rider accepts the offer.
8. The order is assigned to the rider.
9. Location and order events are shared through Redis and Socket.IO.

## Real-Time Tracking

Socket.IO is used to communicate real-time order events, including:

- Rider location updates.
- Rider assignment notifications.
- Order-related events.

Clients can join their relevant order room to receive tracking updates.

## Testing

Run the payment and dispatch integration test:

```bash
node scripts/test-dispatch.js
```

The integration test checks:

- Customer and rider login.
- Order creation.
- Payment webhook verification.
- Duplicate webhook rejection.
- Delivery offer creation.
- Rider acceptance.
- Final payment and rider assignment.

## Security

- Passwords are hashed before storage.
- JWT authentication protects private routes.
- Role-based access control restricts sensitive operations.
- Webhook signatures are verified.
- API rate limiting helps prevent excessive requests.
- Helmet adds HTTP security headers.
- Environment variables are used for sensitive credentials.

## Future Improvements

- Automated load testing with large numbers of orders and riders.
- Advanced batching and surge-aware dispatch.
- Expanded automated test coverage.
- Improved monitoring and observability.

## Author

Developed as a backend engineering project.

GitHub: https://github.com/Srajjj/tomato-pulse-backend
