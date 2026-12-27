
import express from "express";
import pool from "../db.js";
import redis from "../redis.js";

import {
  authenticateToken,
  authorizeRoles,
  authorizeSelf
} from "../middleware/auth.js";

const router = express.Router();

// Update rider's live location
router.post(
  "/:id/location",
  authenticateToken,
  authorizeRoles("rider"),
  authorizeSelf,
  async (req, res) => {
    try {
      const riderId = Number(req.params.id);
      const { latitude, longitude } = req.body;

      if (!Number.isInteger(riderId) || riderId <= 0) {
        return res.status(400).json({
          success: false,
          message: "Invalid rider ID"
        });
      }

      if (
        typeof latitude !== "number" ||
        typeof longitude !== "number" ||
        latitude < -90 ||
        latitude > 90 ||
        longitude < -180 ||
        longitude > 180
      ) {
        return res.status(400).json({
          success: false,
          message: "Valid latitude and longitude are required"
        });
      }

      const result = await pool.query(
        `UPDATE riders
         SET last_seen = NOW()
         WHERE id = $1
         RETURNING id`,
        [riderId]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          success: false,
          message: "Rider not found"
        });
      }

      const location = {
        riderId,
        latitude,
        longitude,
        recordedAt: new Date().toISOString()
      };

      await pool.query(
        `INSERT INTO rider_locations
         (rider_id, latitude, longitude)
         VALUES ($1, $2, $3)`,
        [riderId, latitude, longitude]
      );

      try {
        await redis.set(
          `rider:location:${riderId}`,
          JSON.stringify(location),
          { ex: 60 }
        );

        await redis.publish(
          "rider-location-events",
          JSON.stringify(location)
        );
      } catch (redisError) {
        console.error("Redis location error:", redisError.message);
      }

      const io = req.app.get("io");

      const activeOrders = await pool.query(
        `SELECT id FROM orders
         WHERE rider_id = $1
         AND status NOT IN ('delivered', 'cancelled')`,
        [riderId]
      );

      for (const order of activeOrders.rows) {
        io?.to(`order:${order.id}`).emit(
          "rider-location-updated",
          location
        );
      }

      return res.status(200).json({
        success: true,
        message: "Rider location updated",
        location
      });

    } catch (error) {
      console.error("Location update error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to update rider location"
      });
    }
  }
);

// Get pending delivery offers for a rider
router.get(
  "/:id/offers",
  authenticateToken,
  authorizeRoles("rider"),
  authorizeSelf,
  async (req, res) => {
    try {
      const riderId = Number(req.params.id);

      if (!Number.isInteger(riderId) || riderId <= 0) {
        return res.status(400).json({
          success: false,
          message: "Invalid rider ID"
        });
      }

      const result = await pool.query(
        `SELECT
           d.id AS offer_id,
           d.order_id,
           d.expires_at,
           o.customer_name,
           o.items,
           o.delivery_address,
           o.total,
           o.status AS order_status
         FROM dispatch_offers d
         JOIN orders o ON o.id = d.order_id
         JOIN payments p ON p.order_id = o.id
         WHERE d.rider_id = $1
           AND d.status = 'pending'
           AND d.expires_at > NOW()
           AND p.status = 'succeeded'
           AND o.rider_id IS NULL
         ORDER BY d.created_at DESC`,
        [riderId]
      );

      return res.status(200).json({
        success: true,
        count: result.rows.length,
        offers: result.rows
      });

    } catch (error) {
      console.error("Fetch rider offers error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to fetch rider offers"
      });
    }
  }
);

// Check rider online status
router.get("/:id/status", async (req, res) => {
  try {
    const riderId = Number(req.params.id);

    if (!Number.isInteger(riderId) || riderId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid rider ID"
      });
    }

    const result = await pool.query(
      `SELECT
         id,
         last_seen,
         CASE
           WHEN last_seen >= NOW() - INTERVAL '5 minutes'
           THEN 'online'
           ELSE 'offline'
         END AS status
       FROM riders
       WHERE id = $1`,
      [riderId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Rider not found"
      });
    }

    return res.status(200).json({
      success: true,
      rider: result.rows[0]
    });

  } catch (error) {
    console.error("Rider status error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to check rider status"
    });
  }
});

// Rider accepts a delivery offer
router.post(
  "/:id/offers/:offerId/accept",
  authenticateToken,
  authorizeRoles("rider"),
  authorizeSelf,
  async (req, res) => {
    const { id, offerId } = req.params;
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      // Find and lock the offer
      const offerResult = await client.query(
        `SELECT * FROM dispatch_offers
         WHERE id = $1 AND rider_id = $2
         FOR UPDATE`,
        [offerId, id]
      );

      if (offerResult.rows.length === 0) {
        await client.query("ROLLBACK");

        return res.status(404).json({
          success: false,
          message: "Offer not found"
        });
      }

      const offer = offerResult.rows[0];

      if (offer.status !== "pending") {
        await client.query("ROLLBACK");

        return res.status(409).json({
          success: false,
          message: "Offer is no longer available"
        });
      }

      if (new Date(offer.expires_at) <= new Date()) {
        await client.query(
          "UPDATE dispatch_offers SET status = 'expired' WHERE id = $1",
          [offerId]
        );

        await client.query("COMMIT");

        return res.status(410).json({
          success: false,
          message: "Offer has expired"
        });
      }

      // Lock the order
      const orderResult = await client.query(
        "SELECT * FROM orders WHERE id = $1 FOR UPDATE",
        [offer.order_id]
      );

      if (
        orderResult.rows.length === 0 ||
        orderResult.rows[0].rider_id !== null
      ) {
        await client.query("ROLLBACK");

        return res.status(409).json({
          success: false,
          message: "Order is already assigned or unavailable"
        });
      }

      // Assign order to rider
      await client.query(
        "UPDATE orders SET rider_id = $1 WHERE id = $2",
        [id, offer.order_id]
      );

      await client.query(
        "UPDATE dispatch_offers SET status = 'accepted' WHERE id = $1",
        [offerId]
      );

      // Close other pending offers for this order
      await client.query(
        `UPDATE dispatch_offers
         SET status = 'rejected'
         WHERE order_id = $1
           AND id != $2
           AND status = 'pending'`,
        [offer.order_id, offerId]
      );

      await client.query("COMMIT");

      const io = req.app.get("io");

      io?.to(`order:${offer.order_id}`).emit("rider-assigned", {
        orderId: offer.order_id,
        riderId: Number(id)
      });

      try {
        await redis.publish(
          "order-events",
          JSON.stringify({
            type: "RIDER_ASSIGNED",
            orderId: offer.order_id,
            riderId: Number(id)
          })
        );
      } catch (redisError) {
        console.error("Redis publish error:", redisError.message);
      }

      return res.status(200).json({
        success: true,
        message: "Delivery offer accepted successfully",
        orderId: offer.order_id,
        riderId: Number(id)
      });

    } catch (error) {
      await client.query("ROLLBACK");

      console.error("Offer acceptance error:", error);

      return res.status(500).json({
        success: false,
        message: "Could not accept offer"
      });

    } finally {
      client.release();
    }
  }
);

export default router;
