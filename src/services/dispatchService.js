
// Intelligent Order Dispatch Service

import pool from "../db.js";
import redis from "../redis.js";

// Calculate estimated delivery time
export function calculateETA(distanceKm) {
  const averageSpeed = 25;
  const preparationTime = 10;
  return Math.ceil(preparationTime + (distanceKm / averageSpeed) * 60);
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

    // Lock order to prevent simultaneous assignments
    const orderResult = await client.query(
      `SELECT o.id, o.rider_id, o.restaurant_id, r.name AS rider_name
       FROM orders o
       LEFT JOIN riders r ON r.id = o.rider_id
       WHERE o.id = $1
       FOR UPDATE OF o`,
      [order.id]
    );

    if (!orderResult.rows.length) {
      throw new Error(`Order ${order.id} was not found`);
    }

    const currentOrder = orderResult.rows[0];

    // Already assigned
    if (currentOrder.rider_id != null) {
      await client.query("COMMIT");
      transactionStarted = false;

      return buildAssignment(
        order.id,
        currentOrder.rider_id,
        currentOrder.rider_name,
        "assigned",
        5
      );
    }

    // Select nearest available rider with capacity
    const riderResult = await client.query(
      `SELECT
         r.id,
         r.name,
         COALESCE(loc.latitude, rest.latitude) AS latitude,
         COALESCE(loc.longitude, rest.longitude) AS longitude,

         CASE
           WHEN loc.latitude IS NOT NULL
             AND loc.longitude IS NOT NULL
             AND rest.latitude IS NOT NULL
             AND rest.longitude IS NOT NULL
           THEN
             6371 * 2 * ASIN(SQRT(
               POWER(SIN(RADIANS(loc.latitude - rest.latitude) / 2), 2)
               +
               COS(RADIANS(rest.latitude))
               * COS(RADIANS(loc.latitude))
               * POWER(SIN(RADIANS(loc.longitude - rest.longitude) / 2), 2)
             ))
           ELSE 999999
         END AS distance_km,

         (
           COALESCE(active.active_count, 0)
           + COALESCE(pending.pending_count, 0)
         ) AS workload

       FROM riders r

       JOIN orders target_order
         ON target_order.id = $1

       LEFT JOIN restaurants rest
         ON rest.id = target_order.restaurant_id

       LEFT JOIN LATERAL (
         SELECT latitude, longitude
         FROM rider_locations
         WHERE rider_id = r.id
         ORDER BY recorded_at DESC
         LIMIT 1
       ) loc ON TRUE

       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS active_count
         FROM orders
         WHERE rider_id = r.id
           AND status IN (
             'confirmed',
             'preparing',
             'out_for_delivery'
           )
       ) active ON TRUE

       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS pending_count
         FROM dispatch_offers
         WHERE rider_id = r.id
           AND status = 'pending'
           AND expires_at > NOW()
       ) pending ON TRUE

       WHERE r.is_available = TRUE
         AND r.last_seen >= NOW() - INTERVAL '5 minutes'
         AND r.capacity > (
           COALESCE(active.active_count, 0)
           + COALESCE(pending.pending_count, 0)
         )

         AND NOT EXISTS (
           SELECT 1
           FROM dispatch_offers old_offer
           WHERE old_offer.order_id = $1
             AND old_offer.rider_id = r.id
         )

       ORDER BY
         distance_km ASC,
         workload ASC,
         r.last_seen DESC,
         r.id ASC

       LIMIT 1
       FOR UPDATE OF r SKIP LOCKED`,
      [order.id]
    );

    // No eligible rider
    if (!riderResult.rows.length) {
      await client.query("COMMIT");
      transactionStarted = false;

      console.log(`No eligible rider for order ${order.id}`);

      return buildAssignment(order.id, null, null, "unassigned", 5);
    }

    const rider = riderResult.rows[0];
    const distanceKm =
      Number(rider.distance_km) < 999999
        ? Number(Number(rider.distance_km).toFixed(2))
        : 5;

    // Create a 30-second offer
    const offerResult = await client.query(
      `INSERT INTO dispatch_offers
         (order_id, rider_id, status, expires_at)
       VALUES ($1, $2, 'pending', NOW() + INTERVAL '30 seconds')
       ON CONFLICT (order_id, rider_id) DO NOTHING
       RETURNING id`,
      [order.id, rider.id]
    );

    if (!offerResult.rows.length) {
      await client.query("COMMIT");
      transactionStarted = false;

      return buildAssignment(order.id, null, null, "unassigned", distanceKm);
    }

    await client.query("COMMIT");
    transactionStarted = false;

    // Redis expiry cache
    try {
      await redis.set(
        `offer:${order.id}:${rider.id}`,
        "pending",
        { ex: 30 }
      );
    } catch (redisError) {
      console.error("Redis offer error:", redisError.message);
    }

    console.log("DISPATCH SUCCESS:", {
      orderId: order.id,
      riderId: rider.id,
      riderName: rider.name,
      distanceKm
    });

    return buildAssignment(
      order.id,
      rider.id,
      rider.name,
      "offered",
      distanceKm
    );

  } catch (error) {
    if (transactionStarted) {
      await client.query("ROLLBACK").catch(() => {});
    }

    console.error("DISPATCH ERROR:", error.message);
    throw error;

  } finally {
    client.release();
  }
}

// Build assignment response
function buildAssignment(orderId, riderId, riderName, status, distanceKm) {
  return {
    orderId,
    riderId,
    deliveryPartner: riderName,
    distanceKm,
    estimatedTime: calculateETA(distanceKm),
    status
  };
}
