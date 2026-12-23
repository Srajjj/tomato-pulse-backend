import express from "express";
import pool from "../db.js";

const router = express.Router();

// Get all orders
router.get("/", async (req, res) => {
  try {
      const result = await pool.query(
            "SELECT * FROM orders ORDER BY created_at DESC"
                );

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
router.post("/", async (req, res) => {
  try {
      const { customer_name, items, delivery_address } = req.body;

          if (!customer_name || !items || !delivery_address) {
                return res.status(400).json({
                        success: false,
                                message: "All fields are required",
                                      });
                                          }

                                              const result = await pool.query(
                                                    `INSERT INTO orders (customer_name, items, delivery_address, status)
                                                           VALUES ($1, $2, $3, $4)
                                                                  RETURNING *`,
                                                                        [customer_name, JSON.stringify(items), delivery_address, "pending"]
                                                                            );

                                                                                res.status(201).json({
                                                                                      success: true,
                                                                                            order: result.rows[0],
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
                                                    message: "Order not found"
                                                          });
                                                              }

                                                                  res.status(200).json({
                                                                        success: true,
                                                                              order: result.rows[0]
                                                                                  });

                                                                                    } catch (error) {
                                                                                        console.error(error);
                                                                                            res.status(500).json({
                                                                                                  success: false,
                                                                                                        message: "Failed to fetch order"
                                                                                                            });
                                                                                                              }
                                                                                                              });
                                                                                                                                                                                                                                       
                                                                                                                          export default router;
                                                                                                                        // Update order status
                                                                                                                        router.patch("/:id/status", async (req, res) => {
                                                                                                                          try {
                                                                                                                              const { id } = req.params;
                                                                                                                                  const { status } = req.body;

                                                                                                                                      const allowedStatuses = [
                                                                                                                                            "pending",
                                                                                                                                                  "confirmed",
                                                                                                                                                        "preparing",
                                                                                                                                                              "out_for_delivery",
                                                                                                                                                                    "delivered",
                                                                                                                                                                          "cancelled"
                                                                                                                                                                              ];

                                                                                                                                                                                  if (!allowedStatuses.includes(status)) {
                                                                                                                                                                                        return res.status(400).json({
                                                                                                                                                                                                success: false,
                                                                                                                                                                                                        message: "Invalid order status"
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
                                                                                                                                                                                                                                                                                     message: "Order not found"
                                                                                                                                                                                                                                                                                           });
                                                                                                                                                                                                                                                                                               }

                                                                                                                                                                                                                                                                                                   res.json({
                                                                                                                                                                                                                                                                                                         success: true,
                                                                                                                                                                                                                                                                                                               order: result.rows[0]
                                                                                                                                                                                                                                                                                                                   });

                                                                                                                                                                                                                                                                                                                     } catch (error) {
                                                                                                                                                                                                                                                                                                                         console.error(error);
                                                                                                                                                                                                                                                                                                                             res.status(500).json({
                                                                                                                                                                                                                                                                                                                                   success: false,
                                                                                                                                                                                                                                                                                                                                         message: "Failed to update order status"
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
                                                    message: "Order not found"
                                                          });
                                                              }

                                                                  res.json({
                                                                        success: true,
                                                                              order: result.rows[0]
                                                                                  });

                                                                                    } catch (error) {
                                                                                        console.error(error);
                                                                                            res.status(500).json({
                                                                                                  success: false,
                                                                                                        message: "Failed to fetch order"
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
                                                                                                                                                                  message: "Order not found"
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
                                                                                                                                                                                                                                  });
                                                                                                                            