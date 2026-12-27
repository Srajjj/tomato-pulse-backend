import pool from "../src/db.js";
import { assignDeliveryPartner } from "../src/services/dispatchService.js";

const RIDER_COUNT = 100;
const ORDER_COUNT = 200;

async function runSimulator() {
  const runId = `g2-${Date.now()}`;
  const client = await pool.connect();

  let riderIds = [];
  let orderIds = [];

  try {
    console.log("Starting G2 simulator...");
    console.log(`Run ID: ${runId}`);

    await client.query("BEGIN");

    // Find an existing restaurant
    const restaurantResult = await client.query(
      `SELECT id, latitude, longitude
       FROM restaurants
       ORDER BY id
       LIMIT 1`
    );

    if (!restaurantResult.rows.length) {
      throw new Error("No restaurant found. Create a restaurant first.");
    }

    const restaurant = restaurantResult.rows[0];
    const baseLat = Number(restaurant.latitude ?? 29.9459652);
    const baseLng = Number(restaurant.longitude ?? 76.8161496);

    console.log("Restaurant:", restaurant.id);

    // Create 100 simulator riders
    console.log("Creating 100 riders...");

    for (let i = 1; i <= RIDER_COUNT; i++) {
      const riderResult = await client.query(
        `INSERT INTO riders
          (name, email, password_hash, capacity, is_available, last_seen)
         VALUES ($1, $2, $3, 2, TRUE, NOW())
         RETURNING id`,
        [
          `G2 Simulator Rider ${i}`,
          `${runId}-rider-${i}@example.com`,
          `simulator-only-${runId}`
        ]
      );

      const riderId = riderResult.rows[0].id;
      riderIds.push(riderId);

      const latitude = baseLat + (Math.random() - 0.5) * 0.02;
      const longitude = baseLng + (Math.random() - 0.5) * 0.02;

      await client.query(
        `INSERT INTO rider_locations (rider_id, latitude, longitude)
         VALUES ($1, $2, $3)`,
        [riderId, latitude, longitude]
      );
    }

    // Create 200 paid and confirmed orders
    console.log("Creating 200 orders...");

    for (let i = 1; i <= ORDER_COUNT; i++) {
      const orderResult = await client.query(
        `INSERT INTO orders
          (restaurant_id, customer_name, items, delivery_address,
           status, total, idempotency_key)
         VALUES ($1, $2, $3, $4, 'confirmed', 250, $5)
         RETURNING id`,
        [
          restaurant.id,
          `G2 Simulator Customer ${i}`,
          JSON.stringify([
            { name: "Pizza", quantity: 1, price: 250, subtotal: 250 }
          ]),
          `G2 Simulator Delivery ${i}, Kurukshetra`,
          `${runId}-order-${i}`
        ]
      );

      const orderId = orderResult.rows[0].id;
      orderIds.push(orderId);

      await client.query(
        `INSERT INTO payments
          (order_id, amount, status, provider_event_id)
         VALUES ($1, 250, 'succeeded', $2)`,
        [orderId, `${runId}-payment-${i}`]
      );

      await client.query(
        `INSERT INTO order_status_history (order_id, status)
         VALUES ($1, 'pending'), ($1, 'confirmed')`,
        [orderId]
      );
    }

    await client.query("COMMIT");

    console.log("Test data created successfully.");
    console.log(`Riders: ${riderIds.length}`);
    console.log(`Orders: ${orderIds.length}`);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }

  // Run actual dispatch logic for all 200 orders
  console.log("Starting dispatch simulation...");

  const startTime = Date.now();
  let offered = 0;
  let unassigned = 0;
  let failed = 0;

  for (let i = 0; i < orderIds.length; i++) {
    try {
      const result = await assignDeliveryPartner({ id: orderIds[i] });

      if (result.status === "offered" || result.status === "assigned") {
        offered++;
      } else {
        unassigned++;
      }
    } catch (error) {
      failed++;
      console.error(`Order ${orderIds[i]} failed:`, error.message);
    }

    if ((i + 1) % 25 === 0) {
      console.log(`Processed ${i + 1}/${ORDER_COUNT} orders`);
    }
  }

  const durationSeconds = ((Date.now() - startTime) / 1000).toFixed(2);

  console.log("\n========== G2 SIMULATION RESULTS ==========");
  console.log(`Riders created:       ${riderIds.length}`);
  console.log(`Orders processed:     ${orderIds.length}`);
  console.log(`Offers created:       ${offered}`);
  console.log(`Unassigned orders:    ${unassigned}`);
  console.log(`Failed dispatches:    ${failed}`);
  console.log(`Execution time:       ${durationSeconds} seconds`);
  console.log("===========================================\n");

  const verification = await pool.query(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'pending') AS pending_offers,
       COUNT(DISTINCT rider_id) AS riders_with_offers
     FROM dispatch_offers
     WHERE order_id = ANY($1::bigint[])
       AND created_at >= NOW() - INTERVAL '10 minutes'`,
    [orderIds]
  );

  console.log("Database verification:", verification.rows[0]);
}

runSimulator()
  .catch(error => {
    console.error("G2 SIMULATOR FAILED:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
