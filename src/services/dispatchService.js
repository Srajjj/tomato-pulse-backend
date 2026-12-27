
// Intelligent Order Dispatch Service

import pool from "../db.js";
import redis from "../redis.js";

// Calculate estimated delivery time
export function calculateETA(distanceKm) {
  const averageSpeed = 25; // km per hour
  const preparationTime = 10; // minutes

  const travelTime = (distanceKm / averageSpeed) * 60;

  return Math.ceil(preparationTime + travelTime);
}

// Assign delivery partner to an order
export async function assignDeliveryPartner(order) {
  if (order?.id == null) {
    throw new TypeError("An order with an ID is required for dispatch");
  }

  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query("BEGIN");
    transactionStarted = true;

    // Lock the order to prevent concurrent assignment
    const orderResult = await client.query(
      `SELECT o.id, o.rider_id, r.name AS rider_name
       FROM orders o
       LEFT JOIN riders r ON r.id = o.rider_id
       WHERE o.id = $1
       FOR UPDATE OF o`,
      [order.id]
    );

    if (orderResult.rows.length === 0) {
      throw new Error(`Order ${order.id} was not found`);
    }

    const existingAssignment = orderResult.rows[0];

    // Return existing assignment if already assigned
    if (existingAssignment.rider_id != null) {
      if (existingAssignment.rider_name == null) {
        throw new Error(
          `Assigned rider for order ${order.id} was not found`
        );
      }

      await client.query("COMMIT");
      transactionStarted = false;

      return buildAssignment(
        order.id,
        existingAssignment.rider_id,
        existingAssignment.rider_name,
        "assigned"
      );
    }

    // Select an available rider with capacity
    // Exclude riders who have already received an offer for this order
    const riderResult = await client.query(
      `SELECT r.id, r.name
       FROM riders r
       WHERE r.is_available = TRUE
         AND r.last_seen >= NOW() - INTERVAL '60 seconds'

         AND r.capacity > (
           (
             SELECT COUNT(*)
             FROM orders active_order
             WHERE active_order.rider_id = r.id
               AND active_order.status NOT IN ('delivered', 'cancelled')
           )
           +
           (
             SELECT COUNT(*)
             FROM dispatch_offers offer
             WHERE offer.rider_id = r.id
               AND offer.status = 'pending'
               AND offer.expires_at > NOW()
           )
         )

         AND NOT EXISTS (
           SELECT 1
           FROM dispatch_offers previous_offer
           WHERE previous_offer.order_id = $1
             AND previous_offer.rider_id = r.id
         )

       ORDER BY (
         (
           SELECT COUNT(*)
           FROM orders active_order
           WHERE active_order.rider_id = r.id
             AND active_order.status NOT IN ('delivered', 'cancelled')
         )
         +
         (
           SELECT COUNT(*)
           FROM dispatch_offers offer
           WHERE offer.rider_id = r.id
             AND offer.status = 'pending'
             AND offer.expires_at > NOW()
         )
       ),
       r.last_seen DESC,
       r.id

       LIMIT 1
       FOR UPDATE OF r SKIP LOCKED`,
      [order.id]
    );

    // No eligible rider found
    if (riderResult.rows.length === 0) {
      await client.query("COMMIT");
      transactionStarted = false;

      return buildAssignment(
        order.id,
        null,
        null,
        "unassigned"
      );
    }

    const rider = riderResult.rows[0];

    // Create a delivery offer valid for 30 seconds
    await client.query(
      `INSERT INTO dispatch_offers
       (order_id, rider_id, status, expires_at)
       VALUES ($1, $2, 'pending', NOW() + INTERVAL '30 seconds')
       ON CONFLICT (order_id, rider_id)
       DO UPDATE SET
         status = 'pending',
         expires_at = NOW() + INTERVAL '30 seconds'`,
      [order.id, rider.id]
    );

    // Commit database transaction
    await client.query("COMMIT");
    transactionStarted = false;

    // Store offer expiry in Redis
    try {
      await redis.set(
        `offer:${order.id}:${rider.id}`,
        "pending",
        { ex: 30 }
      );
    } catch (redisError) {
      console.error(
        "Redis offer error:",
        redisError.message
      );
    }

    return buildAssignment(
      order.id,
      rider.id,
      rider.name,
      "offered"
    );

  } catch (error) {
    if (transactionStarted) {
      await client.query("ROLLBACK").catch(() => {});
    }

    throw error;

  } finally {
    client.release();
  }
}

// Build assignment response
function buildAssignment(orderId, riderId, riderName, status) {
  const distanceKm = 5; // Temporary default distance

  return {
    orderId,
    riderId,
    deliveryPartner: riderName,
    distanceKm,
    estimatedTime: calculateETA(distanceKm),
    status
  };
}
