# tomato-pulse-backend
Intelligent order Dispatched and Real-time Delivery Tracking Backend 

## About the Project

Tomato Pulse is an intelligent order dispatch and real-time delivery tracking backend.

It provides REST APIs to create orders, retrieve order details, update order status, and maintain order status history.

## Features

- Create new orders
- Fetch all orders
- Fetch a specific order by ID
- Update order status
- Track complete order status history
- Delete orders
- PostgreSQL database integration
- Input validation and error handling

## Technologies Used

- Node.js
- Express.js
- PostgreSQL
- Neon Database
- JavaScript
- REST API

## API Endpoints

Base URL: `http://localhost:3000`

| Method | Endpoint | Description |
|---|---|---|
| GET | `/health` | Check server health |
| POST | `/api/orders` | Create a new order |
| GET | `/api/orders` | Get all orders |
| GET | `/api/orders/:id` | Get order by ID |
| PATCH | `/api/orders/:id/status` | Update order status |
| GET | `/api/orders/:id/history` | Get order status history |
| DELETE | `/api/orders/:id` | Delete an order |

## Database Setup

This project uses PostgreSQL with Neon Database.

### Database Tables

- orders: Stores customer orders and delivery details.
- order_status_history: Stores every status change of an order.

## Input Validation & Testing

The API validates incoming order data before saving it.

- Customer name must be a non-empty string.
- Delivery address must be a non-empty string.
- Items must be a non-empty array.
- Each item must have a positive integer quantity.
- Invalid requests return appropriate error messages.
- Order status updates are recorded in order_status_history.

### Tested Scenarios

- Invalid customer name (number or empty string).
- Invalid delivery address (number or empty string).
- Empty or invalid items array.
- Missing, zero, negative, decimal, or string quantity.
- Successful order creation.
- Successful order status updates.
- Order status history tracking.

## Project Setup

### Prerequisites

- Node.js
- npm
- PostgreSQL database (Neon)

# Installation

1. Clone the repository:
   
      git clone https://github.com/Srajjj/tomato-pulse-backend.git

      2. Open the project folder:
         
            cd tomato-pulse-backend

            3. Install dependencies:
               
                  npm install

                  4. Create a ".env" file in the root folder and add:
                     
                        DATABASE_URL=your_neon_database_url
                        PORT=3000

                        5. Start the development server:
                           
                              npm run dev

                              The server will run on port 3000.