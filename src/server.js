import express from "express";
import cors from "cors";
import helmet from "helmet";
import dotenv from "dotenv";
import ordersRouter from "./routes/orders.js";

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

                                    // Handle unknown routes
                                    app.use((req, res) => {
                                      res.status(404).json({
                                          success: false,
                                              message: "Route not found",
                                                });
                                                });

                                                // Start server
                                                app.listen(PORT, () => {
                                                  console.log(`Tomato Pulse Backend running on port ${PORT}`);
                                                  });