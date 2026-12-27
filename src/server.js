
import express from "express";
import cors from "cors";
import helmet from "helmet";
import dotenv from "dotenv";
import { rateLimit } from "express-rate-limit";
import "./offerExpiryWorker.js";
import { createServer } from "http";
import { Server } from "socket.io";

import ordersRouter from "./routes/orders.js";
import ridersRouter from "./routes/riders.js";
import authRouter from "./routes/auth.js";
import paymentsRouter from "./routes/payments.js";
import supportRouter from "./routes/support.js";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;
// API rate limiter
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
    limit: 100,
      standardHeaders: "draft-8",
        legacyHeaders: false,
          message: {
              success: false,
                  message: "Too many requests. Please try again later."
                    }
                    });

// Security and middleware
app.use(helmet());
app.use(cors());

// Preserve raw request body for payment webhook signature verification
app.use(
  express.json({
    verify: (req, res, buf) => {
      req.rawBody = Buffer.from(buf);
    },
  })
);

// Welcome route
app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Welcome to Tomato Pulse Backend!",
    project: "Intelligent Order Dispatch System",
    version: "1.0.0",
  });
});

// Health check route
app.get("/health", (req, res) => {
  res.status(200).json({
    success: true,
    status: "healthy",
    timestamp: new Date().toISOString(),
  });
});

// API routes
app.use("/api", apiLimiter);
app.use("/api/orders", ordersRouter);
app.use("/api/riders", ridersRouter);
app.use("/api/auth", authRouter);
app.use("/api/payments", paymentsRouter);
app.use("/api/support", supportRouter);

// Handle unknown routes
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found",
  });
});

// Start server
const server = createServer(app);

const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
  },
});

app.set("io", io);

io.on("connection", (socket) => {
  console.log("Client connected:", socket.id);

  socket.on("join-order", (orderId) => {
    socket.join(`order:${orderId}`);
  });

  socket.on("disconnect", () => {
    console.log("Client disconnected:", socket.id);
  });
});

server.listen(PORT, () => {
  console.log(`Tomato Pulse Backend running on port ${PORT}`);
});
