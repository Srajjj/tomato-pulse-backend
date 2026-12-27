# Tomato Pulse Backend

**Intelligent Order Dispatch and Real-Time Delivery Tracking Backend**

## About the Project

Tomato Pulse is a backend system designed to manage food orders, intelligently assign delivery partners, and support real-time delivery tracking.

It provides REST APIs for customer authentication, order management, delivery partner management, dispatch offers, and live order updates.

The backend uses PostgreSQL for persistent data storage, Redis for caching and event publishing, JWT for authentication, and Socket.IO for real-time communication.

## Features

### Authentication and Security
- Customer, rider, and restaurant registration.
- Secure password hashing using bcrypt.
- JWT-based authentication.
- Role-based access control.
- Protected order creation and rider operations.

### Order Management
- Create and retrieve orders.
- Fetch individual order details.
- Update order status with transition validation.
- Maintain order status history.
- Delete eligible pending customer orders.
- Idempotency key support to prevent duplicate order creation.
- Customer-based order ownership.

### Intelligent Delivery Dispatch
- Automatic delivery partner assignment.
- Rider availability and online status checks.
- Delivery partner capacity consideration.
- Time-limited delivery offers.
- Offer acceptance and rejection of competing offers.
- Expired offer processing and reassignment attempts.

### Real-Time Tracking
- Rider location updates.
- Rider online/offline status.
- Socket.IO-based order status notifications.
- Live rider location events for connected order rooms.

### Database and Infrastructure
- PostgreSQL database integration.
- Neon Database hosting.
- Redis integration using Upstash REST API.
- Background offer-expiry processing using a scheduled polling worker.

## Technologies Used

| Technology | Purpose |
|---|---|
| Node.js | Backend runtime |
| Express.js | REST API framework |
| PostgreSQL | Relational database |
| Neon | Hosted PostgreSQL |
| Redis / Upstash | Caching and event publishing |
| Socket.IO | Real-time communication |
| JWT | Authentication |
| bcryptjs | Password hashing |
| Helmet | HTTP security headers |
| CORS | Cross-origin resource sharing |
| JavaScript | Backend development |

## Project Structure

```text
tomato-pulse-backend/
│
├── src/
│   ├── middleware/
│   │   └── auth.js
│   │
│   ├── models/
│   │   └── schema.sql
│   │
│   ├── routes/
│   │   ├── auth.js
│   │   ├── orders.js
│   │   └── riders.js
│   │
│   ├── services/
│   │   └── dispatchService.js
│   │
│   ├── db.js
│   ├── redis.js
│   ├── offerExpiryWorker.js
│   └── server.js
│
├── .env
├── .gitignore
├── package.json
├── package-lock.json
└── README.md
```

## API Documentation

Base URL:

```text
http://localhost:3000
```

### 1. Authentication APIs

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/auth/register` | Register a user |
| POST | `/api/auth/login` | Authenticate a user and generate JWT |

Supported roles:
- customer
- rider
- restaurant

### 2. Order APIs

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/orders` | Create an order |
| GET | `/api/orders` | Get authenticated user's orders |
| GET | `/api/orders/:id` | Get a specific order |
| PATCH | `/api/orders/:id/status` | Update order status |
| GET | `/api/orders/:id/history` | Get order status history |
| DELETE | `/api/orders/:id` | Delete an eligible pending order |

Order creation requires:
- Valid customer JWT.
- `Idempotency-Key` request header.
- Customer name.
- Delivery address.
- Non-empty items array with positive integer quantities.

### 3. Rider APIs

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/riders/:id/location` | Update rider location |
| GET | `/api/riders/:id/status` | Check rider online status |
| POST | `/api/riders/:id/offers/:offerId/accept` | Accept delivery offer |

Rider location updates and offer acceptance require rider authentication and matching rider identity.

### 4. Health API

| Method | Endpoint | Description |
|---|---|---|
| GET | `/health` | Check server health |

## Authentication

Protected APIs use JWT authentication.

Include the token in the request header:

```text
Authorization: Bearer YOUR_JWT_TOKEN
```

Passwords are hashed using bcrypt before storage.

JWT tokens expire after 1 day.

## Order Status Workflow

Valid order status transitions:

```text
pending
   |
   v
confirmed
   |
   v
preparing
   |
   v
out_for_delivery
   |
   v
delivered
```

An order can also be cancelled from the pending, confirmed, or preparing states.

Invalid status transitions are rejected.

## Real-Time Events

Socket.IO supports real-time order communication.

### Client Events

| Event | Description |
|---|---|
| `join-order` | Join an order-specific room |

### Server Events

| Event | Description |
|---|---|
| `order-status-updated` | Notifies clients about order status changes |
| `rider-location-updated` | Sends rider location updates |
| `rider-assigned` | Notifies clients when a rider is assigned |

## Database Setup

The project uses PostgreSQL through Neon Database.

Important tables include:

- `customers` – Customer account information.
- `riders` – Delivery partner information.
- `restaurants` – Restaurant account information.
- `orders` – Order and delivery information.
- `order_status_history` – Order status changes.
- `dispatch_offers` – Delivery partner offers.
- `rider_locations` – Rider location history.

Database schema is available in:

```text
src/models/schema.sql
```

## Project Setup

### Prerequisites

- Node.js
- npm
- PostgreSQL database
- Neon Database account
- Upstash Redis account

### Installation

Clone the repository:

```bash
git clone https://github.com/Srajjj/tomato-pulse-backend.git
```

Navigate to the project:

```bash
cd tomato-pulse-backend
```

Install dependencies:

```bash
npm install
```

### Environment Variables

Create a `.env` file in the project root:

```env
PORT=3000

DATABASE_URL=your_neon_database_connection_string

JWT_SECRET=your_secure_random_secret

UPSTASH_REDIS_REST_URL=your_upstash_redis_rest_url

UPSTASH_REDIS_REST_TOKEN=your_upstash_redis_rest_token
```

Replace the placeholders with your actual credentials.

**Important:** Never commit or share your `.env` file.

### Run the Project

Start the development server:

```bash
npm run dev
```

Start the production-mode Node.js process:

```bash
npm start
```

The backend runs on port `3000` by default.

## Testing Examples

### Register a Customer

```bash
curl -X POST http://localhost:3000/api/auth/register \
-H "Content-Type: application/json" \
-d '{"name":"Test Customer","email":"customer@example.com","password":"TestPass123!","role":"customer"}'
```

### Login

```bash
curl -X POST http://localhost:3000/api/auth/login \
-H "Content-Type: application/json" \
-d '{"email":"customer@example.com","password":"TestPass123!","role":"customer"}'
```

### Create an Order

```bash
curl -X POST http://localhost:3000/api/orders \
-H "Content-Type: application/json" \
-H "Authorization: Bearer YOUR_JWT_TOKEN" \
-H "Idempotency-Key: unique-order-key-001" \
-d '{"customer_name":"Test Customer","delivery_address":"Test Address","items":[{"name":"Burger","quantity":2}]}'
```

## Tested Scenarios

The following scenarios have been tested during development:

- Customer registration and login.
- JWT token generation.
- Password-based authentication.
- Unauthorized order creation rejection.
- Customer order creation.
- Customer order retrieval.
- Duplicate order prevention using idempotency keys.
- Unauthorized order status update rejection.
- Order history retrieval.
- Individual order access control.
- Access denial for orders not owned by the authenticated customer.
- Rider location update and online status.
- Delivery offer acceptance.
- Socket.IO order status event delivery.

## Future Improvements

- Payment gateway integration.
- More comprehensive automated API tests.
- Production deployment and monitoring.
- Enhanced dispatch retry and rider-selection logic.
- Stronger Socket.IO authentication and room authorization.
- More detailed API documentation using Swagger/OpenAPI.
- Transactional improvements and advanced order lifecycle management.

## Repository

GitHub: https://github.com/Srajjj/tomato-pulse-backend

---

**Tomato Pulse Backend – Intelligent Dispatch and Real-Time Delivery Tracking.**