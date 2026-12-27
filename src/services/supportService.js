import pool from "../db.js";

// Tool 1: Fetch actual order tracking information
async function getOrderTracking(orderId, customerId) {
  const result = await pool.query(
    `SELECT
       o.id AS order_id,
       o.status AS order_status,
       o.created_at,
       o.updated_at,
       p.status AS payment_status,
       r.name AS rider_name,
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
     WHERE o.id = $1 AND o.customer_id = $2`,
    [orderId, customerId]
  );

  if (!result.rows.length) {
    return null;
  }

  return result.rows[0];
}

// Tool 2: Analyse order delay using actual status history
async function analyseOrderDelay(orderId, customerId) {
  const orderResult = await pool.query(
    `SELECT id, status, created_at, updated_at
     FROM orders
     WHERE id = $1 AND customer_id = $2`,
    [orderId, customerId]
  );

  if (!orderResult.rows.length) {
    return null;
  }

  const historyResult = await pool.query(
    `SELECT status, changed_at
     FROM order_status_history
     WHERE order_id = $1
     ORDER BY changed_at ASC`,
    [orderId]
  );

  const eventsResult = await pool.query(
    `SELECT event_type, event_data, created_at
     FROM order_events
     WHERE order_id = $1
     ORDER BY created_at ASC`,
    [orderId]
  );

  const order = orderResult.rows[0];
  const history = historyResult.rows;
  const events = eventsResult.rows;

  const latestHistory = history.at(-1);

  let delayReason = "insufficient_data";

  if (order.status === "pending") {
    delayReason = "order_confirmation_pending";
  } else if (order.status === "confirmed") {
    delayReason = "restaurant_preparation_pending";
  } else if (order.status === "preparing") {
    delayReason = "food_preparation_in_progress";
  } else if (order.status === "out_for_delivery") {
    delayReason = "delivery_in_progress";
  } else if (order.status === "delivered") {
    delayReason = "no_active_delay";
  } else if (order.status === "cancelled") {
    delayReason = "order_cancelled";
  }

  return {
    orderId: order.id,
    currentStatus: order.status,
    createdAt: order.created_at,
    updatedAt: order.updated_at,
    latestStatusChange: latestHistory?.changed_at ?? null,
    statusHistory: history,
    operationalEvents: events,
    delayReason
  };
}

// Main support service
export async function answerSupportQuestion({
  orderId,
  customerId,
  question
}) {
  const normalizedQuestion = question.toLowerCase();

  if (
    normalizedQuestion.includes("where") ||
    normalizedQuestion.includes("track") ||
    normalizedQuestion.includes("location")
  ) {
    const tracking = await getOrderTracking(orderId, customerId);

    if (!tracking) {
      return {
        success: false,
        message: "Order not found or access denied."
      };
    }

    return {
      success: true,
      tool: "getOrderTracking",
      answer: "Here is the latest tracking information available for your order.",
      data: tracking
    };
  }

  if (
    normalizedQuestion.includes("late") ||
    normalizedQuestion.includes("delay") ||
    normalizedQuestion.includes("why")
  ) {
    const analysis = await analyseOrderDelay(orderId, customerId);

    if (!analysis) {
      return {
        success: false,
        message: "Order not found or access denied."
      };
    }

    return {
      success: true,
      tool: "analyseOrderDelay",
      answer: "This explanation is based on your order status and recorded events.",
      data: analysis
    };
  }

  return {
    success: false,
    message: "Please ask about your order location or delivery delay."
  };
}
