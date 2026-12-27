import express from "express";
import { authenticateToken, authorizeRoles } from "../middleware/auth.js";
import { answerSupportQuestion } from "../services/supportService.js";

const router = express.Router();

// POST /api/support/ask
router.post(
  "/ask",
  authenticateToken,
  authorizeRoles("customer"),
  async (req, res) => {
    try {
      const { orderId, question } = req.body;

      if (!Number.isInteger(Number(orderId)) || Number(orderId) <= 0) {
        return res.status(400).json({
          success: false,
          message: "A valid orderId is required."
        });
      }

      if (typeof question !== "string" || !question.trim()) {
        return res.status(400).json({
          success: false,
          message: "A question is required."
        });
      }

      const result = await answerSupportQuestion({
        orderId: Number(orderId),
        customerId: req.user.id,
        question: question.trim()
      });

      return res.status(result.success ? 200 : 404).json(result);
    } catch (error) {
      console.error("Support API error:", error);
      return res.status(500).json({
        success: false,
        message: "Unable to process your support request."
      });
    }
  }
);

export default router;
