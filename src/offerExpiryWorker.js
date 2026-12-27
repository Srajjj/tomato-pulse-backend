
import pool from "./db.js";
import { assignDeliveryPartner } from "./services/dispatchService.js";

async function processExpiredOffers() {
  try {
    // Mark expired offers
    await pool.query(
      `UPDATE dispatch_offers
       SET status = 'expired'
       WHERE status = 'pending'
       AND expires_at <= NOW()`
    );

    // Find orders waiting for a rider
    const result = await pool.query(
      `SELECT o.id
       FROM orders o
       WHERE o.rider_id IS NULL
       AND o.status NOT IN ('delivered', 'cancelled')
       AND EXISTS (
         SELECT 1
         FROM dispatch_offers expired
         WHERE expired.order_id = o.id
         AND expired.status = 'expired'
       )
       AND NOT EXISTS (
         SELECT 1
         FROM dispatch_offers d
         WHERE d.order_id = o.id
         AND d.status = 'pending'
         AND d.expires_at > NOW()
       )`
    );

    // Try assigning another available rider
    for (const order of result.rows) {
      try {
        const assignment = await assignDeliveryPartner(order);

        if (assignment.status !== "unassigned") {
          console.log(`Order ${order.id}:`, assignment.status);
        }
      } catch (error) {
        console.error(
          `Dispatch retry failed for order ${order.id}:`,
          error.message
        );
      }
    }
  } catch (error) {
    console.error("Offer expiry worker error:", error.message);
  }
}

// Check every 5 seconds
setInterval(processExpiredOffers, 5000);

console.log("Offer expiry worker started");
