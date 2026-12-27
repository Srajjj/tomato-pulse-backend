
import crypto from "node:crypto";
import pool from "../src/db.js";

const BASE_URL = "http://localhost:3000";
const WEBHOOK_SECRET =
  process.env.PAYMENT_WEBHOOK_SECRET || "whsec_aiopen_r2_test";

async function login(email, password, role) {
  const response = await fetch(`${BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, role })
  });

  const data = await response.json();

  if (!response.ok || !data.token) {
    throw new Error(`Login failed: ${JSON.stringify(data)}`);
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

    const riderLogin = await fetch(`${BASE_URL}/api/riders/3/status`);
    console.log("Rider status:", await riderLogin.json());

    console.log("2. Refreshing test rider location...");

    await pool.query(
      `UPDATE riders
       SET is_available = TRUE, last_seen = NOW(), capacity = 10
       WHERE id = 3`
    );

    await pool.query(
      `INSERT INTO rider_locations (rider_id, latitude, longitude)
       SELECT 3, latitude, longitude
       FROM restaurants
       WHERE id = 1`
    );

    console.log("3. Creating order...");

    const orderResponse = await fetch(`${BASE_URL}/api/orders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${customerToken}`,
        "Idempotency-Key": `payment-test-${Date.now()}`
      },
      body: JSON.stringify({
        customer_name: "Test Customer",
        delivery_address: "NIT Kurukshetra, Haryana",
        items: [{ name: "Pizza", quantity: 1 }]
      })
    });

    const orderData = await orderResponse.json();

    if (!orderResponse.ok) {
      throw new Error(`Order creation failed: ${JSON.stringify(orderData)}`);
    }

    const orderId = orderData.order.id;
    const amount = Number(orderData.order.total);

    console.log("Order created:", orderId, "Amount:", amount);

    console.log("4. Sending payment webhook...");

    const event = {
      id: `evt_test_${Date.now()}`,
      type: "payment.succeeded",
      data: { order_id: orderId, amount }
    };

    const rawBody = JSON.stringify(event);
    const timestamp = Math.floor(Date.now() / 1000);

    const signature = crypto
      .createHmac("sha256", WEBHOOK_SECRET)
      .update(`${timestamp}.${rawBody}`)
      .digest("hex");

    const webhookResponse = await fetch(`${BASE_URL}/api/payments/webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Signature": `t=${timestamp},v1=${signature}`
      },
      body: rawBody
    });

    const webhookData = await webhookResponse.json();
    console.log("Webhook response:", webhookData);

    if (!webhookResponse.ok) {
      throw new Error(`Webhook failed: ${JSON.stringify(webhookData)}`);
    }

    console.log("5. Testing duplicate webhook...");

    const duplicateResponse = await fetch(`${BASE_URL}/api/payments/webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Signature": `t=${timestamp},v1=${signature}`
      },
      body: rawBody
    });

    if (duplicateResponse.ok) {
      throw new Error("Duplicate webhook was accepted.");
    }

    console.log("Duplicate webhook rejected: PASS");

    console.log("6. Fetching actual assigned offer...");

    const offerResult = await pool.query(
      `SELECT id, rider_id, status
       FROM dispatch_offers
       WHERE order_id = $1
         AND status = 'pending'
         AND expires_at > NOW()
       ORDER BY id DESC
       LIMIT 1`,
      [orderId]
    );

    if (!offerResult.rows.length) {
      const assignments = await pool.query(
        `SELECT id, rider_id, status
         FROM dispatch_offers
         WHERE order_id = $1
         ORDER BY id DESC`,
        [orderId]
      );

      console.log("Existing offers:", assignments.rows);
      throw new Error("No active delivery offer was created.");
    }

    const offer = offerResult.rows[0];
    const riderId = Number(offer.rider_id);

    console.log("Offer found:", offer.id, "Assigned rider:", riderId);

    if (riderId !== 3) {
      throw new Error(
        `Offer assigned to rider ${riderId}, but test rider token belongs to rider 3.`
      );
    }

    console.log("7. Accepting delivery offer...");

    const acceptResponse = await fetch(
      `${BASE_URL}/api/riders/${riderId}/offers/${offer.id}/accept`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${riderToken}` }
      }
    );

    const acceptData = await acceptResponse.json();
    console.log("Acceptance response:", acceptData);

    if (!acceptResponse.ok) {
      throw new Error(`Offer acceptance failed: ${JSON.stringify(acceptData)}`);
    }

    const finalOrder = await pool.query(
      `SELECT o.id, o.total, o.status, o.rider_id,
              p.status AS payment_status
       FROM orders o
       LEFT JOIN payments p ON p.order_id = o.id
       WHERE o.id = $1`,
      [orderId]
    );

    console.log("Final order:", finalOrder.rows[0]);

    if (
      finalOrder.rows[0].payment_status !== "succeeded" ||
      String(finalOrder.rows[0].rider_id) !== String(riderId)
    ) {
      throw new Error("Final payment or rider assignment verification failed.");
    }

    console.log("PAYMENT AND DISPATCH TEST COMPLETED SUCCESSFULLY!");

  } catch (error) {
    console.error("TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

testDispatch();
