import pool from "../src/db.js";

const BASE_URL = "http://localhost:3000";

async function login(email, password, role) {
  const response = await fetch(`${BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, role })
  });

  const data = await response.json();

  if (!response.ok || !data.token) {
    throw new Error(`Login failed for ${role}: ${JSON.stringify(data)}`);
  }

  return data.token;
}

async function testDispatch() {
  try {
    console.log("1. Logging in...");

    const customerToken = await login(
      "testcustomer27@example.com",
      "TestPass123!",
      "customer"
    );

    const riderToken = await login(
      "testrider27@example.com",
      "RiderPass123!",
      "rider"
    );

    console.log("Login successful!");

    console.log("2. Activating Rider 3...");

    await pool.query(
      "UPDATE riders SET is_available = TRUE, last_seen = NOW() WHERE id = 3"
    );

    console.log("3. Creating a new order...");

    const orderResponse = await fetch(`${BASE_URL}/api/orders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${customerToken}`,
        "Idempotency-Key": `automated-test-${Date.now()}`
      },
      body: JSON.stringify({
        customer_name: "Test Customer",
        delivery_address: "NIT Kurukshetra, Haryana",
        items: [{ name: "Pizza", quantity: 1 }]
      })
    });

    const orderData = await orderResponse.json();

    if (!orderResponse.ok) {
      throw new Error(JSON.stringify(orderData));
    }

    const orderId = orderData.order.id;

    console.log("Order created:", orderId);
    console.log("Dispatch:", orderData.deliveryAssignment);

    if (
      orderData.deliveryAssignment?.status !== "offered" ||
      String(orderData.deliveryAssignment.riderId) !== "3"
    ) {
      throw new Error("Rider 3 did not receive the offer.");
    }

    console.log("4. Accepting offer...");

    const offerResult = await pool.query(
      `SELECT id FROM dispatch_offers
       WHERE order_id = $1 AND rider_id = 3
       AND status = 'pending' AND expires_at > NOW()
       ORDER BY id DESC LIMIT 1`,
      [orderId]
    );

    if (!offerResult.rows.length) {
      throw new Error("Active offer not found.");
    }

    const offerId = offerResult.rows[0].id;

    const acceptResponse = await fetch(
      `${BASE_URL}/api/riders/3/offers/${offerId}/accept`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${riderToken}`
        }
      }
    );

    const acceptData = await acceptResponse.json();

    console.log("Acceptance response:", acceptData);

    if (!acceptResponse.ok) {
      throw new Error("Offer acceptance failed.");
    }

    const finalOrder = await pool.query(
      "SELECT id, rider_id, status FROM orders WHERE id = $1",
      [orderId]
    );

    console.log("Final order:", finalOrder.rows[0]);
    console.log("DISPATCH TEST COMPLETED SUCCESSFULLY!");

  } catch (error) {
    console.error("TEST FAILED:", error.message);
  } finally {
    await pool.end();
  }
}

testDispatch();