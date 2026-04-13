require("dotenv").config();

const express = require("express");
const path = require("path");
const {
  GeoRoutesClient,
  CalculateRoutesCommand,
} = require("@aws-sdk/client-geo-routes");
const {
  KinesisClient,
  PutRecordCommand,
} = require("@aws-sdk/client-kinesis");
const { MongoClient } = require("mongodb");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

const routesClient = new GeoRoutesClient({
  region: process.env.AWS_REGION || "ap-southeast-1",
});

const kinesisClient = new KinesisClient({
  region: process.env.AWS_REGION || "ap-southeast-1",
});

const mongoClient = new MongoClient(process.env.MONGODB_URI);

// Tracking state
let trackingActive = false;

// Send vehicle positions to Kinesis (positions come from frontend)
async function sendToKinesis(vehicles) {
  const streamName = process.env.KINESIS_STREAM_NAME;

  for (const v of vehicles) {
    const event = {
      vehicleId: v.vehicleId,
      timestamp: new Date().toISOString(),
      latitude: v.latitude,
      longitude: v.longitude,
      engineTemp: Math.round((85 + Math.random() * 5) * 10) / 10, // 85.0–90.0°C
    };

    try {
      await kinesisClient.send(
        new PutRecordCommand({
          StreamName: streamName,
          PartitionKey: v.vehicleId,
          Data: Buffer.from(JSON.stringify(event)),
        })
      );
      console.log(`Sent event for ${v.vehicleId}`);
    } catch (err) {
      console.error(`Kinesis error for ${v.vehicleId}:`, err.message);
    }
  }
}

// Serve API key and region to frontend (avoids hardcoding secrets in JS)
app.get("/api/config", (req, res) => {
  res.json({
    apiKey: process.env.AMAZON_LOCATION_API_KEY,
    region: process.env.AWS_REGION || "ap-southeast-1",
  });
});

// Proxy route calculation to Amazon Location
app.post("/api/route", async (req, res) => {
  try {
    const { origin, destination } = req.body;

    const command = new CalculateRoutesCommand({
      Origin: origin,
      Destination: destination,
      TravelMode: "Car",
      LegGeometryFormat: "Simple",
    });

    const response = await routesClient.send(command);
    const geometry = response.Routes[0].Legs[0].Geometry.LineString;

    res.json({ geometry });
  } catch (err) {
    console.error("Route calculation failed:", err);
    res.status(500).json({ error: "Route calculation failed" });
  }
});

// Start tracking
app.post("/api/tracking/start", (req, res) => {
  trackingActive = true;
  res.json({ status: "started" });
});

// Stop tracking
app.post("/api/tracking/stop", (req, res) => {
  trackingActive = false;
  res.json({ status: "stopped" });
});

// Receive vehicle positions from frontend and send to Kinesis
app.post("/api/tracking/send", async (req, res) => {
  if (!trackingActive) {
    return res.json({ status: "not_tracking" });
  }
  const { vehicles } = req.body; // [{ vehicleId, latitude, longitude }, ...]
  if (!vehicles || !Array.isArray(vehicles)) {
    return res.status(400).json({ error: "vehicles array required" });
  }
  await sendToKinesis(vehicles);
  res.json({ status: "sent" });
});

// Get latest positions from MongoDB time series collection
app.get("/api/positions", async (req, res) => {
  try {
    const dbName = process.env.MONGODB_DATABASE || "vehicle_tracker";
    const db = mongoClient.db(dbName);
    const collection = db.collection("vehicle_positions");

    const vehicleIds = ["V-001", "V-002", "V-003"];
    const results = await Promise.all(
      vehicleIds.map((id) =>
        collection
          .find({ vehicleId: id })
          .sort({ timestamp: -1 })
          .limit(10)
          .toArray()
      )
    );

    const vehicles = {};
    vehicleIds.forEach((id, i) => {
      vehicles[id] = results[i].map((doc) => ({
        timestamp: doc.timestamp,
        latitude: doc.latitude,
        longitude: doc.longitude,
        engineTemp: doc.engineTemp,
      }));
    });

    res.json({ vehicles });
  } catch (err) {
    console.error("Failed to fetch positions:", err.message);
    res.status(500).json({ error: "Failed to fetch positions" });
  }
});

// Get nearby geofence breaches (within 1 km, last 1 hour)
app.get("/api/breaches/nearby", async (req, res) => {
  try {
    const lat = parseFloat(req.query.lat);
    const lng = parseFloat(req.query.lng);
    if (isNaN(lat) || isNaN(lng)) {
      return res.status(400).json({ error: "lat and lng query parameters are required" });
    }

    const db = mongoClient.db(process.env.MONGODB_DATABASE || "vehicle_tracker");
    const collection = db.collection("geofence_breaches");
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);

    const breaches = await collection.aggregate([
      {
        $geoNear: {
          near: { type: "Point", coordinates: [lng, lat] },
          distanceField: "distance",
          maxDistance: 1000,
          spherical: true,
          query: { windowEnd: { $gte: oneHourAgo } }
        }
      },
      { $sort: { distance: 1 } },
      {
        $project: {
          _id: 0,
          vehicleId: 1,
          windowEnd: 1,
          latitude: { $arrayElemAt: ["$location.coordinates", 1] },
          longitude: { $arrayElemAt: ["$location.coordinates", 0] },
          distance: { $round: ["$distance", 1] }
        }
      }
    ]).toArray();

    res.json({ breaches });
  } catch (err) {
    console.error("Failed to fetch nearby breaches:", err.message);
    res.status(500).json({ error: "Failed to fetch nearby breaches" });
  }
});

// Connect to MongoDB on server start
mongoClient
  .connect()
  .then(() => console.log("Connected to MongoDB"))
  .catch((err) => console.error("MongoDB connection failed:", err.message));

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
