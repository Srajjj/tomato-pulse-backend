
import express from "express";
import crypto from "crypto";
import pool from "../db.js";
import { assignDeliveryPartner } from "../services/dispatchService.js";

const router = express.Router();

const WEBHOOK_SECRET =
  process.env.PAYMENT_WEBHOOK_SECRET || "whsec_aiopen_r2_test";

const MAX_TIMESTAMP_AGE = 300;

// POST /api/payments/webhook
router.post("/webhook", async (req, res) => {
  const signatureHeader = req.headers["x-signature"];

  if (!req.rawBody || typeof signatureHeader !== "string") {
    return res.status(400).json({
      success: false,
      message: "Missing raw body or webhook signature",
    });
  }

  // Parse timestamp and signature
  const parts = {};

  for (const part of signatureHeader.split(",")) {
    const index = part.indexOf("=");

    if (index <= 0) {
      return res.status(401).json({
        success: false,
        message: "Invalid signature format",
      });
    }

    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();

    if (parts[key] !== undefined) {
      return res.status(401).json({
        success: false,
        message: "Duplicate signature field",
      });
    }

    parts[key] = value;
  }

  const timestamp = Number(parts.t);
  const receivedSignature = parts.v1;

  if (
    !Number.isSafeInteger(timestamp) ||
    !/^[a-f0-9]{64}$/i.test(receivedSignature || "") ||
    Object.keys(parts).some(key => key !== "t" && key !== "v1")
  ) {
    return res.status(401).json({
      success: false,
      message: "Invalid signature format",
    });
  }

  // Reject old or future timestamps
  const currentTime = Math.floor(Date.now() / 1000);

  if (Math.abs(currentTime - timestamp) > MAX_TIMESTAMP_AGE) {
    return res.status(401).json({
      success: false,
      message: "Webhook timestamp expired",
    });
  }

  // Verify HMAC SHA256 against the exact raw request body
  const signedPayload =
    `${timestamp}.${req.rawBody.toString("utf8")}`;

  const expectedSignature = crypto
    .createHmac("sha256", WEBHOOK_SECRET)
    .update(signedPayload)
    .digest("hex");

  const receivedBuffer = Buffer.from(receivedSignature, "hex");
  const expectedBuffer = Buffer.from(expectedSignature, "hex");

  if (
    receivedBuffer.length !== expectedBuffer.length ||
    !crypto.timingSafeEqual(receivedBuffer, expectedBuffer)
  ) {
    return res.status(401).json({
      success: false,
      message: "Invalid webhook signature",
    });
  }

  const event = req.body;

  if (
    !event ||
    typeof event.id !== "string" ||
    event.id.trim() === "" ||
    event.type !== "payment.succeeded" ||
    !event.data ||
    !/^[1-9]\d*$/.test(String(event.data.order_id)) ||
    !Number.isFinite(Number(event.data.amount)) ||
    Number(event.data.amount) <= 0
  ) {
    return res.status(400).json({
      success: false,
      message: "Invalid payment event",
    });
  }

  const amount = Number(event.data.amount);
  const client = await pool.connect();

  let transactionStarted = false;
  let orderForDispatch = null;

  try {
    await client.query("BEGIN");
    transactionStarted = true;

    // Lock order to prevent concurrent webhook processing
    const orderResult = await client.query(
      "SELECT * FROM orders WHERE id = $1 FOR UPDATE",
      [event.data.order_id]
    );

    if (orderResult.rows.length === 0) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    const order = orderResult.rows[0];

    // Reject previously processed provider event
    const duplicateEvent = await client.query(
      `SELECT id FROM payments
       WHERE provider_event_id = $1`,
      [event.id]
    );

    if (duplicateEvent.rows.length > 0) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return res.status(409).json({
        success: false,
        message: "Duplicate payment event",
      });
    }

    if (order.status !== "pending") {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return res.status(409).json({
        success: false,
        message: "Order cannot be accepted in its current status",
      });
    }

    // Verify amount against server-calculated order total
    const orderTotal = Number(order.total);

    if (
      !Number.isFinite(orderTotal) ||
      orderTotal <= 0 ||
      Math.abs(amount - orderTotal) > 0.001
    ) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return res.status(400).json({
        success: false,
        message: "Payment amount does not match order total",
      });
    }

    // Update existing pending payment, or create one if absent
    const paymentResult = await client.query(
      `UPDATE payments
       SET amount = $1,
           status = 'succeeded',
           provider_event_id = $2
       WHERE order_id = $3
         AND status = 'pending'
         AND provider_event_id IS NULL
       RETURNING id`,
      [amount, event.id, event.data.order_id]
    );

    if (paymentResult.rows.length === 0) {
      const existingPayment = await client.query(
        "SELECT id FROM payments WHERE order_id = $1",
        [event.data.order_id]
      );

      if (existingPayment.rows.length > 0) {
        await client.query("ROLLBACK");
        transactionStarted = false;

        return res.status(409).json({
          success: false,
          message: "Payment already processed",
        });
      }

      await client.query(
        `INSERT INTO payments
         (order_id, amount, status, provider_event_id)
         VALUES ($1, $2, 'succeeded', $3)`,
        [event.data.order_id, amount, event.id]
      );
    }

    // Confirm order only after successful payment
    const updatedOrder = await client.query(
      `UPDATE orders
       SET status = 'confirmed',
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [event.data.order_id]
    );

    await client.query(
      `INSERT INTO order_status_history (order_id, status)
       VALUES ($1, 'confirmed')`,
      [event.data.order_id]
    );

    await client.query("COMMIT");
    transactionStarted = false;

    orderForDispatch = updatedOrder.rows[0];

  } catch (error) {
    if (transactionStarted) {
      await client.query("ROLLBACK").catch(() => {});
    }

    if (error.code === "23505") {
      return res.status(409).json({
        success: false,
        message: "Duplicate payment event",
      });
    }

    console.error("Payment webhook error:", error);

    return res.status(500).json({
      success: false,
      message: "Payment webhook processing failed",
    });

  } finally {
    client.release();
  }

  // Dispatch only after payment transaction succeeds
  let deliveryAssignment = null;

  try {
    deliveryAssignment = await assignDeliveryPartner(orderForDispatch);
  } catch (error) {
    console.error("Post-payment dispatch error:", error);
  }

  // Notify connected tracking clients
  const io = req.app.get("io");

  io?.to(`order:${orderForDispatch.id}`).emit(
    "order-status-updated",
    {
      orderId: orderForDispatch.id,
      status: "confirmed",
      updatedAt: orderForDispatch.updated_at,
    }
  );

  return res.status(200).json({
    success: true,
    message: "Payment verified and order accepted",
    order: orderForDispatch,
    deliveryAssignment,
  });
});

export default router;
