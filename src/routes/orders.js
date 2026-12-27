
import express from "express";
import pool from "../db.js";
import { assignDeliveryPartner } from "../services/dispatchService.js";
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
router.get(
  "/",
  authenticateToken,
  async (req, res) => {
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
  }
);

// Create order with authentication, idempotency and restaurant assignment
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
            !Number.isInteger(item.quantity) ||
            item.quantity <= 0
        )
      ) {
        return res.status(400).json({
          success: false,
          message: "Each item must have a valid positive quantity"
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

      // Create order with restaurant assignment
      const result = await client.query(
        `INSERT INTO orders
         (customer_id, restaurant_id, customer_name, items,
          delivery_address, status, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [
          req.user.id,
          restaurantId,
          customer_name.trim(),
          JSON.stringify(items),
          delivery_address.trim(),
          "pending",
          key
        ]
      );

      // Save initial order status
      await client.query(
        `INSERT INTO order_status_history (order_id, status)
         VALUES ($1, $2)`,
        [result.rows[0].id, "pending"]
      );

      await client.query("COMMIT");
      transactionStarted = false;

      // Assign delivery partner
      const deliveryAssignment = await assignDeliveryPartner(
        result.rows[0]
      );

      return res.status(201).json({
        success: true,
        order: result.rows[0],
        deliveryAssignment
      });

    } catch (error) {
      if (transactionStarted) {
        await client.query("ROLLBACK").catch(() => {});
      }

      // Handle duplicate idempotency key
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
router.get(
  "/:id",
  authenticateToken,
  async (req, res) => {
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
  }
);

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
