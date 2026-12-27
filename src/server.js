import express from "express";
import cors from "cors";
import helmet from "helmet";
import dotenv from "dotenv";
import "./offerExpiryWorker.js";
import { createServer } from "http";
import { Server } from "socket.io";
import ordersRouter from "./routes/orders.js";
import ridersRouter from "./routes/riders.js";
import authRouter from "./routes/auth.js";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

// Security and middleware
app.use(helmet());
app.use(cors());
app.use(express.json());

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

// Orders API
app.use("/api/orders", ordersRouter);
app.use("/api/riders", ridersRouter);
app.use("/api/auth", authRouter);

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
    methods: ["GET", "POST"]
  }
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