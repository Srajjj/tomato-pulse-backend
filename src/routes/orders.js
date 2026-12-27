
import express from "express";
import pool from "../db.js";
import MENU from "../menu.js";
import {
  authenticateToken,
  authorizeRoles
} from "../middleware/auth.js";

const router = express.Router();

const statusTransitions = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["preparing", "cancelled"],
  preparing: ["out_for_delivery", "cancelled"],
  out_for_delivery: ["delivered"],
  delivered: [],
  cancelled: []
};

const allowedStatuses = Object.keys(statusTransitions);

// Get orders belonging to the logged-in user
router.get("/", authenticateToken, async (req, res) => {
  try {
    let query;
    let params;

    if (req.user.role === "customer") {
      query = "SELECT * FROM orders WHERE customer_id = $1 ORDER BY created_at DESC";
      params = [req.user.id];
    } else if (req.user.role === "rider") {
      query = "SELECT * FROM orders WHERE rider_id = $1 ORDER BY created_at DESC";
      params = [req.user.id];
    } else if (req.user.role === "restaurant") {
      query = "SELECT * FROM orders WHERE restaurant_id = $1 ORDER BY created_at DESC";
      params = [req.user.id];
    } else {
      return res.status(403).json({
        success: false,
        message: "Access denied"
      });
    }

    const result = await pool.query(query, params);

    res.json({
      success: true,
      orders: result.rows
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch orders"
    });
  }
});

// Create order with server-side pricing
router.post(
  "/",
  authenticateToken,
  authorizeRoles("customer"),
  async (req, res) => {
    const client = await pool.connect();
    let transactionStarted = false;

    try {
      const { customer_name, items, delivery_address } = req.body;
      const idempotencyKey = req.headers["idempotency-key"];

      if (
        typeof idempotencyKey !== "string" ||
        idempotencyKey.trim() === "" ||
        idempotencyKey.length > 255
      ) {
        return res.status(400).json({
          success: false,
          message: "A valid Idempotency-Key header is required"
        });
      }

      if (
        typeof customer_name !== "string" ||
        customer_name.trim() === ""
      ) {
        return res.status(400).json({
          success: false,
          message: "Customer name is required"
        });
      }

      if (
        typeof delivery_address !== "string" ||
        delivery_address.trim() === ""
      ) {
        return res.status(400).json({
          success: false,
          message: "Delivery address is required"
        });
      }

      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({
          success: false,
          message: "Items must be a non-empty array"
        });
      }

      if (
        items.some(
          item =>
            !item ||
            typeof item !== "object" ||
            Array.isArray(item) ||
            typeof item.name !== "string" ||
            !Number.isInteger(item.quantity) ||
            item.quantity <= 0 ||
            item.quantity > 100
        )
      ) {
        return res.status(400).json({
          success: false,
          message: "Each item must have a valid name and quantity between 1 and 100"
        });
      }

      // Calculate prices using server-side menu
      const pricedItems = [];

      for (const item of items) {
        const menuKey = item.name.trim().toLowerCase();
        const menuItem = MENU[menuKey];

        if (!menuItem) {
          return res.status(400).json({
            success: false,
            message: `Item not available: ${item.name}`
          });
        }

        pricedItems.push({
          name: menuItem.name,
          quantity: item.quantity,
          price: menuItem.price,
          subtotal: menuItem.price * item.quantity
        });
      }

      const total = pricedItems.reduce(
        (sum, item) => sum + item.subtotal,
        0
      );

      if (!Number.isSafeInteger(total) || total <= 0) {
        return res.status(400).json({
          success: false,
          message: "Invalid order total"
        });
      }

      const key = idempotencyKey.trim();

      // Check duplicate request
      const existing = await client.query(
        "SELECT * FROM orders WHERE idempotency_key = $1",
        [key]
      );

      if (existing.rows.length > 0) {
        return res.status(200).json({
          success: true,
          message: "Duplicate request. Existing order returned.",
          order: existing.rows[0]
        });
      }

      // Find an available restaurant
      const restaurantResult = await client.query(
        "SELECT id FROM restaurants ORDER BY id LIMIT 1"
      );

      if (restaurantResult.rows.length === 0) {
        return res.status(503).json({
          success: false,
          message: "No restaurant available"
        });
      }

      const restaurantId = restaurantResult.rows[0].id;

      await client.query("BEGIN");
      transactionStarted = true;

      // Create order with calculated total
      const result = await client.query(
        `INSERT INTO orders
         (customer_id, restaurant_id, customer_name, items,
          delivery_address, status, idempotency_key, total)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING *`,
        [
          req.user.id,
          restaurantId,
          customer_name.trim(),
          JSON.stringify(pricedItems),
          delivery_address.trim(),
          "pending",
          key,
          total
        ]
      );

      const order = result.rows[0];

      // Save initial order status
      await client.query(
        `INSERT INTO order_status_history (order_id, status)
         VALUES ($1, $2)`,
        [order.id, "pending"]
      );

      // Create pending payment record
      await client.query(
        `INSERT INTO payments (order_id, amount, status)
         VALUES ($1, $2, 'pending')
         ON CONFLICT (order_id) DO NOTHING`,
        [order.id, total]
      );

      await client.query("COMMIT");
      transactionStarted = false;

      // Dispatch waits for successful payment webhook
      return res.status(201).json({
        success: true,
        message: "Order created. Awaiting payment confirmation.",
        order,
        paymentStatus: "pending",
        deliveryAssignment: null
      });

    } catch (error) {
      if (transactionStarted) {
        await client.query("ROLLBACK").catch(() => {});
      }

      if (error.code === "23505") {
        const existing = await pool.query(
          "SELECT * FROM orders WHERE idempotency_key = $1",
          [req.headers["idempotency-key"]?.trim()]
        );

        if (existing.rows.length > 0) {
          return res.status(200).json({
            success: true,
            message: "Duplicate request. Existing order returned.",
            order: existing.rows[0]
          });
        }
      }

      console.error("Order creation error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to create order"
      });

    } finally {
      client.release();
    }
  }
);

// Get a specific order
router.get("/:id", authenticateToken, async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT * FROM orders WHERE id = $1",
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Order not found"
      });
    }

    const order = result.rows[0];

    const hasAccess =
      (req.user.role === "customer" &&
        String(order.customer_id) === String(req.user.id)) ||
      (req.user.role === "rider" &&
        String(order.rider_id) === String(req.user.id)) ||
      (req.user.role === "restaurant" &&
        String(order.restaurant_id) === String(req.user.id));

    if (!hasAccess) {
      return res.status(403).json({
        success: false,
        message: "Access denied"
      });
    }

    res.json({
      success: true,
      order
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch order"
    });
  }
});

// Track an order and its assigned rider location
router.get("/:id/track", authenticateToken, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT
         o.id AS order_id,
         o.customer_id,
         o.restaurant_id,
         o.status AS order_status,
         o.delivery_address,
         o.created_at,
         o.updated_at,
         p.status AS payment_status,
         r.id AS rider_id,
         r.name AS rider_name,
         r.last_seen,
         loc.latitude,
         loc.longitude,
         loc.recorded_at AS location_updated_at
       FROM orders o
       LEFT JOIN payments p ON p.order_id = o.id
       LEFT JOIN riders r ON r.id = o.rider_id
       LEFT JOIN LATERAL (
         SELECT latitude, longitude, recorded_at
         FROM rider_locations
         WHERE rider_id = r.id
         ORDER BY recorded_at DESC
         LIMIT 1
       ) loc ON TRUE
       WHERE o.id = $1`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Order not found"
      });
    }

    const tracking = result.rows[0];

    const authorized =
      (req.user.role === "customer" &&
        String(tracking.customer_id) === String(req.user.id)) ||
      (req.user.role === "rider" &&
        String(tracking.rider_id) === String(req.user.id)) ||
      (req.user.role === "restaurant" &&
        String(tracking.restaurant_id) === String(req.user.id));

    if (!authorized) {
      return res.status(403).json({
        success: false,
        message: "Access denied"
      });
    }

    delete tracking.customer_id;
    delete tracking.restaurant_id;

    return res.status(200).json({
      success: true,
      tracking
    });

  } catch (error) {
    console.error("Order tracking error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to track order"
    });
  }
});

// Update order status
router.patch(
  "/:id/status",
  authenticateToken,
  authorizeRoles("restaurant", "rider"),
  async (req, res) => {
    const client = await pool.connect();

    try {
      const { id } = req.params;
      const { status } = req.body;

      if (!allowedStatuses.includes(status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid order status"
        });
      }

      await client.query("BEGIN");

      const currentResult = await client.query(
        "SELECT * FROM orders WHERE id = $1 FOR UPDATE",
        [id]
      );

      if (currentResult.rows.length === 0) {
        await client.query("ROLLBACK");

        return res.status(404).json({
          success: false,
          message: "Order not found"
        });
      }

      const order = currentResult.rows[0];

      if (
        req.user.role === "restaurant" &&
        String(order.restaurant_id) !== String(req.user.id)
      ) {
        await client.query("ROLLBACK");

        return res.status(403).json({
          success: false,
          message: "You cannot update this order"
        });
      }

      if (
        req.user.role === "rider" &&
        String(order.rider_id) !== String(req.user.id)
      ) {
        await client.query("ROLLBACK");

        return res.status(403).json({
          success: false,
          message: "You cannot update this order"
        });
      }

      if (!statusTransitions[order.status]?.includes(status)) {
        await client.query("ROLLBACK");

        return res.status(409).json({
          success: false,
          message: `Cannot change status from ${order.status} to ${status}`
        });
      }

      // Prevent order progression without successful payment
      if (status !== "cancelled") {
        const paymentResult = await client.query(
          `SELECT status FROM payments
           WHERE order_id = $1`,
          [id]
        );

        if (
          paymentResult.rows.length === 0 ||
          paymentResult.rows[0].status !== "succeeded"
        ) {
          await client.query("ROLLBACK");

          return res.status(409).json({
            success: false,
            message: "Order payment has not been completed"
          });
        }
      }

      const result = await client.query(
        `UPDATE orders
         SET status = $1, updated_at = NOW()
         WHERE id = $2
         RETURNING *`,
        [status, id]
      );

      await client.query(
        `INSERT INTO order_status_history (order_id, status)
         VALUES ($1, $2)`,
        [id, status]
      );

      await client.query("COMMIT");

      const io = req.app.get("io");

      io?.to(`order:${id}`).emit("order-status-updated", {
        orderId: id,
        status,
        updatedAt: result.rows[0].updated_at
      });

      res.json({
        success: true,
        order: result.rows[0]
      });

    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      console.error(error);

      res.status(500).json({
        success: false,
        message: "Failed to update order status"
      });

    } finally {
      client.release();
    }
  }
);

// Delete own pending order
router.delete(
  "/:id",
  authenticateToken,
  authorizeRoles("customer"),
  async (req, res) => {
    try {
      const result = await pool.query(
        `DELETE FROM orders
         WHERE id = $1
         AND customer_id = $2
         AND status = 'pending'
         AND NOT EXISTS (
           SELECT 1 FROM payments
           WHERE payments.order_id = orders.id
           AND payments.status = 'succeeded'
         )
         RETURNING *`,
        [req.params.id, req.user.id]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          success: false,
          message: "Pending order not found or cannot be deleted"
        });
      }

      res.json({
        success: true,
        message: "Order deleted successfully",
        order: result.rows[0]
      });

    } catch (error) {
      console.error(error);
      res.status(500).json({
        success: false,
        message: "Failed to delete order"
      });
    }
  }
);

// Get order status history
router.get(
  "/:id/history",
  authenticateToken,
  async (req, res) => {
    try {
      const orderResult = await pool.query(
        "SELECT * FROM orders WHERE id = $1",
        [req.params.id]
      );

      if (orderResult.rows.length === 0) {
        return res.status(404).json({
          success: false,
          message: "Order not found"
        });
      }

      const order = orderResult.rows[0];

      const hasAccess =
        (req.user.role === "customer" &&
          String(order.customer_id) === String(req.user.id)) ||
        (req.user.role === "rider" &&
          String(order.rider_id) === String(req.user.id)) ||
        (req.user.role === "restaurant" &&
          String(order.restaurant_id) === String(req.user.id));

      if (!hasAccess) {
        return res.status(403).json({
          success: false,
          message: "Access denied"
        });
      }

      const result = await pool.query(
        `SELECT * FROM order_status_history
         WHERE order_id = $1
         ORDER BY changed_at DESC`,
        [req.params.id]
      );

      res.json({
        success: true,
        history: result.rows
      });

    } catch (error) {
      console.error(error);
      res.status(500).json({
        success: false,
        message: "Failed to fetch order status history"
      });
    }
  }
);

export default router;
