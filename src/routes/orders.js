import express from "express";
import pool from "../db.js";
import { assignDeliveryPartner } from "../services/dispatchService.js";

const router = express.Router();
// Allowed order statuses
const allowedStatuses = [
  "pending",
    "confirmed",
      "preparing",
        "out_for_delivery",
          "delivered",
            "cancelled"
            ];
// Get all orders
router.get("/", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT * FROM orders ORDER BY created_at DESC"
    );

    res.json({
      success: true,
      orders: result.rows,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch orders",
    });
  }
});

// Create an order
router.post("/", async (req, res) => {
  try {
    const { customer_name, items, delivery_address } = req.body;
    if (typeof customer_name !== "string" || customer_name.trim() === "") {
      return res.status(400).json({
        success: false,
        message: "Customer name is required",
      });
    }

    if (typeof delivery_address !== "string" || delivery_address.trim() === "") {
      return res.status(400).json({
        success: false,
        message: "Delivery address is required",
      });
    }

    if (!customer_name || !items || !delivery_address) {
      return res.status(400).json({
        success: false,
        message: "All fields are required",
      });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Items must be a non-empty array",
      });
    }
    if (items.some(item => !item || typeof item !== "object" || Array.isArray(item) || !Number.isInteger(item.quantity) || item.quantity <= 0)) {
      return res.status(400).json({
        success: false,
        message: "Each item must have a valid positive quantity",
      });
    }

    const result = await pool.query(
      `INSERT INTO orders (customer_name, items, delivery_address, status)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [customer_name, JSON.stringify(items), delivery_address, "pending"]
    );
    await pool.query(
      "INSERT INTO order_status_history (order_id, status) VALUES ($1, $2)",
      [result.rows[0].id, "pending"]
    );


    const deliveryAssignment = assignDeliveryPartner(result.rows[0]);

    res.status(201).json({
      success: true,
      order: result.rows[0],
      deliveryAssignment: deliveryAssignment,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      success: false,
      message: "Failed to create order",
    });
  }
});

// Get order by ID
router.get("/:id", async (req, res) => {
  try {
    const { id } = req.params;

    const result = await pool.query(
      "SELECT * FROM orders WHERE id = $1",
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    res.status(200).json({
      success: true,
      order: result.rows[0],
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch order",
    });
  }
});

// Update order status
router.patch("/:id/status", async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order status",
      });
    }

    const result = await pool.query(
      `UPDATE orders
       SET status = $1, updated_at = NOW()
       WHERE id = $2
       RETURNING *`,
      [status, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }
// Save status history
await pool.query(
  `INSERT INTO order_status_history (order_id, status)
     VALUES ($1, $2)`,
       [id, status]
       );
    res.json({
      success: true,
      order: result.rows[0],
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      success: false,
      message: "Failed to update order status",
    });
  }
});

// Delete order by ID
router.delete("/:id", async (req, res) => {
  try {
    const { id } = req.params;

    const result = await pool.query(
      "DELETE FROM orders WHERE id = $1 RETURNING *",
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    res.json({
      success: true,
      message: "Order deleted successfully",
      order: result.rows[0],
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      success: false,
      message: "Failed to delete order",
    });
  }
});
// Get order status history
router.get("/:id/history", async (req, res) => {
  try {
      const { id } = req.params;

          const result = await pool.query(
                `SELECT * FROM order_status_history
                       WHERE order_id = $1
                              ORDER BY changed_at DESC`,
                                    [id]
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
                                                                                        });
export default router;
