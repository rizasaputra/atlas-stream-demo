# Setup Guide

Step-by-step infrastructure setup to run the Vehicle Map Tracker demo. Follow from top to bottom.

## Prerequisites

- Node.js (24+)
- AWS CLI configured (`aws configure`)
- MongoDB Atlas account
- mongosh installed
- AWS account with access to Amazon Location, Kinesis, SES, EventBridge, and Lambda

---

## 1. Clone & Install Dependencies

```bash
npm install
cp .env.example .env
```

Edit `.env` as you go through each section below.

---

## 2. Amazon Location Service

### 2a. Create an API Key

1. Open the [Amazon Location console](https://console.aws.amazon.com/location).
2. Pick your region (e.g. `ap-southeast-1`).
3. Go to **API keys** → **Create API key**.
4. Fill in:
   - **Name**: `vehicle-tracker-demo`
   - **Resources**: select default map, places, and routes providers
   - **Actions**: allow `geo-maps:*` and `geo-routes:*`
   - **Expiration**: no expiry
5. Copy the API key (`v1.public.xxx...`).

### 2b. IAM Permission for Backend

The backend needs `geo-routes:CalculateRoutes`. Add this policy to your IAM user/role:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "geo-routes:CalculateRoutes",
      "Resource": "arn:aws:geo-routes:*::provider/default"
    }
  ]
}
```

### 2c. Update `.env`

```
AMAZON_LOCATION_API_KEY=v1.public.your-api-key
AWS_REGION=ap-southeast-1
```

AWS credentials can be set via `~/.aws/credentials` or by adding `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` to `.env`.

---

## 3. Amazon Kinesis Data Stream

### 3a. Create the Stream

1. Open the [Kinesis console](https://console.aws.amazon.com/kinesis) (same region as step 2).
2. Click **Create data stream**.
3. Fill in:
   - **Name**: `vehicle-tracking-stream`
   - **Capacity mode**: **On-demand**
4. Wait for status to become **Active**.

### 3b. IAM Permission

Add to your IAM policy:

```json
{
  "Effect": "Allow",
  "Action": "kinesis:PutRecord",
  "Resource": "arn:aws:kinesis:*:*:stream/vehicle-tracking-stream"
}
```

### 3c. Register Kinesis Consumers

Stream Processing needs 2 consumers (one for position ingestion, one for breach detection):

```bash
aws kinesis register-stream-consumer \
  --stream-arn <your-stream-arn> \
  --consumer-name position-consumer

aws kinesis register-stream-consumer \
  --stream-arn <your-stream-arn> \
  --consumer-name breach-consumer
```

Note down both consumer ARNs from the output.

### 3d. Update `.env`

```
KINESIS_STREAM_NAME=vehicle-tracking-stream
```

---

## 4. MongoDB Atlas

### 4a. Create Database & Collections

1. Open [MongoDB Atlas console](https://cloud.mongodb.com) → your cluster.
2. **Browse Collections** → **Create Database**:
   - **Database name**: `timeseries_stream_demo`
3. Create collection **`vehicle_positions`** (Time Series):
   - **timeField**: `timestamp`
   - **metaField**: `vehicleId`
   - **granularity**: `seconds`
4. Create collection **`geofence_breaches`** (standard collection).
5. Create a `2dsphere` index on `geofence_breaches`:

```javascript
db.geofence_breaches.createIndex({ location: "2dsphere" })
```

### 4b. Update `.env`

Click **Connect** on your cluster → **Drivers** → **Node.js** → copy the connection string.

```
MONGODB_URI=mongodb+srv://user:password@cluster.xxxxx.mongodb.net/
MONGODB_DATABASE=timeseries_stream_demo
```

---

## 5. Atlas Stream Processing

### 5a. Set Up IAM Role for Atlas

Atlas Stream Processing uses **IAM AssumeRole** to access Kinesis. Setup [Unified AWS Access](https://www.mongodb.com/docs/atlas/security/set-up-unified-aws-access/) if you haven't done it before.

1. In the [AWS IAM console](https://console.aws.amazon.com/iam), create an IAM role:
   - **Trusted entity**: **Custom trust policy** → paste policy from Unified AWS Access page in Atlas
2. Add permission managed policy `AmazonKinesisFullAccess`.
3. Note the **Role ARN**. Return to [Unified AWS Access](https://www.mongodb.com/docs/atlas/security/set-up-unified-aws-access/) page in Atlas, enter the IAM Role ARN, and choose **Validate and Finish**.

### 5b. Create Stream Processing Instance & Connections

1. In Atlas, if you don't have any workspace, start with **Stream Processing** → **Create a stream processing workspace**:
  - Tier `SP2`
  - Workspace name: `vehicle_stream`
  - Provider: `AWS`
  - Region: `Singapore` (or adjust according to your previously selected region)
2. In Atlas Stream Processing page, choose **Manage** button on your workspace.
3. Navigate to **Connection Registry**, choose **Add connection**:
  - First connection:
    - Connection type: Atlas Database
    - Connection name: timeseries-conn
    - Atlas Cluster: your cluster
    - Execute as: Read and write to any database
  - Second connection: 
    - Connection type: AWS Kinesis
    - Connection name: kinesis-vehicle-stream
    - AWS IAM Role ARN: from step 5a
4. Return to Stream Processors page, choose **Connect** button. Choose **Shell**, and then copy the connection string for mongosh.
5. Connect to the stream processor from mongosh.

![Stream Processor mongosh connection](img/stream-processor-mongosh.png)

### 5c. Stream Processor 1 — Position Ingestion

Create a stream processor named `kinesis-to-positions`. We will use this processor to forward Kinesis data stream to time series collection (raw vehicle position data).

```javascript
var pipeline1 = [
  {
    $source: {
      connectionName: "kinesis-vehicle-stream",
      stream: "<your-kinesis-stream-name>",
      config: {
        consumerARN: "<position-consumer-arn-1-from-step-3c>"
      }
    }
  },
  {
    $addFields: { timestamp: { $toDate: "$timestamp" } }
  },
  {
    $emit: {
      connectionName: "timeseries-conn",
      db: "timeseries_stream_demo",
      coll: "vehicle_positions",
      timeseries: {
        timeField: "timestamp",
        metaField: "vehicleId"
      }
    }
  }
]
```

DLQ config:

```javascript
var options1 = {
  dlq: {
    connectionName: "timeseries-conn",
    db: "timeseries_stream_demo",
    coll: "vehicle_positions_dlq"
  }
}
```

```javascript
sp.createStreamProcessor('kinesis-to-positions', pipeline1, options1);
```

### 5d. Stream Processor 2 — Breach Detection

Create a stream processor named `breach-detector`. We will use this processor to detect breaching vehicles (vehicle that are outside allowed geofence for at least 1 minute).

```javascript
var pipeline2 = [
  {
    $source: {
      connectionName: "kinesis-vehicle-stream",
      stream: "<your-kinesis-stream-name>",
      config: {
        consumerARN: "<breach-consumer-arn-2-from-step-3c>"
      }
    }
  },
  {
    $tumblingWindow: {
      boundary: "processingTime",
      interval: { size: 1, unit: "minute" },
      pipeline: [
        {
          $addFields: {
            timestamp: { $toDate: "$timestamp" },
            location: { type: "Point", coordinates: ["$longitude", "$latitude"] },
            outsideGeofence: {
              $or: [
                { $lt: ["$latitude", -6.24918] },
                { $gt: ["$latitude", -6.2402] },
                { $lt: ["$longitude", 106.79911] },
                { $gt: ["$longitude", 106.80813] }
              ]
            }
          }
        },
        {
          $group: {
            _id: "$vehicleId",
            totalCount: { $sum: 1 },
            outsideCount: {
              $sum: { $cond: [{ $eq: ["$outsideGeofence", true] }, 1, 0] }
            },
            lastLat: { $last: "$latitude" },
            lastLng: { $last: "$longitude" },
            windowStart: { $min: "$timestamp" },
            windowEnd: { $max: "$timestamp" }
          }
        },
        {
          $match: {
            $expr: {
              $and: [
                { $eq: ["$totalCount", "$outsideCount"] },
                { $gt: ["$totalCount", 0] }
              ]
            }
          }
        },
        {
          $project: {
            _id: 0,
            vehicleId: "$_id",
            windowStart: 1,
            windowEnd: 1,
            location: {
              type: { $literal: "Point" },
              coordinates: ["$lastLng", "$lastLat"]
            }
          }
        }
      ]
    }
  },
  {
    $merge: {
      into: {
        connectionName: "timeseries-conn",
        db: "timeseries_stream_demo",
        coll: "geofence_breaches"
      }
    }
  }
]
```

DLQ config:

```javascript
var options2 = {
  dlq: {
    connectionName: "timeseries-conn",
    db: "timeseries_stream_demo",
    coll: "geofence_breaches_dlq"
  }
}
```


```javascript
sp.createStreamProcessor('breach-detector', pipeline2, options2);
```

Start both stream processors.

```javascript
sp['kinesis-to-positions'].start();
sp['breach-detector'].start();
```

Verify both stream processors are running.

```javascript
sp.listStreamProcessors();
```

---

## 6. Amazon SES

### 6a. Verify Email Addresses

1. Open the [SES console](https://console.aws.amazon.com/ses) (same region).
2. Go to **Verified identities** → **Create identity** → **Email address**.
3. Verify both sender and recipient emails (both required in sandbox mode).

---

## 7. Amazon EventBridge & Lambda

### 7a. Create the Lambda Function

1. Open the [Lambda console](https://console.aws.amazon.com/lambda).
2. Create a function:
   - **Name**: `sendBreachEmail`
   - **Runtime**: Node.js 24.x
   - **Handler**: `sendBreachEmail.handler`
3. Upload the code from `lambda/sendBreachEmail.mjs`.
4. Set environment variables in Lambda:
   - `SENDER_EMAIL`: verified sender email
   - `RECIPIENT_EMAIL`: verified recipient email
   - `AWS_REGION`: SES region
5. Extend Lambda Timeout from General Configuration to 30 sec.
6. Make sure IAM role used by Lambda has adequate SES permission to send email.

### 7b. Set Up Atlas Trigger → EventBridge

1. In Atlas navigation → **Streaming Data** → **Triggers** → **Add Trigger**.
   - **Trigger Type**: `Database`
   - **Watch Against**: `Collection`
   - **Cluster name**: <your cluster>
   - **Database**: `timeseries_stream_demo`
   - **Collection**: `geofence_breaches`
   - **Operation Type**: **Insert Document** only
   - **Full Document**: disabled
2. Under **Event Type**, select **EventBridge**. Enter your AWS Account ID and region.
3. Add any trigger name. Leave everything else as default, and **Save**.


### 7c. Create EventBridge Rule

1. Open the [EventBridge console](https://console.aws.amazon.com/events). Go to **Partner event sources**. You will find a new Partner event source has automatically been created. Open it, and choose **Associate with event bus**. It will automatically create a custom event bus.
2. Go to the event bus and create a rule:
  - Event bus: use the newly created event bus
  - Event source: `AWS events or EventBridge partner events`
  - Event pattern: `Use pattern form`
  - Event source: `EventBridge partners`
  - Partner: `MongoDB`
  - Event type: `All Events`
  - Target: the `sendBreachEmail` Lambda function from step 7a.

### 7d. Verify

Insert a test document into `geofence_breaches`. Open a new terminal tab, connect with mongosh to your Atlas database cluster, and run:

```javascript
db.geofence_breaches.insertOne({
  vehicleId: "V-TEST",
  windowStart: new Date(),
  windowEnd: new Date(),
  location: { type: "Point", coordinates: [106.812, -6.251] }
})
```

Check your email inbox for the notification. Delete the test document afterwards.

---

## 8. Environment Variables Summary

Your complete `.env` file:

```
# Amazon Location Service
AMAZON_LOCATION_API_KEY=v1.public.your-api-key
AWS_REGION=ap-southeast-1

# Amazon Kinesis
KINESIS_STREAM_NAME=vehicle-tracking-stream

# MongoDB Atlas
MONGODB_URI=mongodb+srv://user:password@cluster.xxxxx.mongodb.net/
MONGODB_DATABASE=timeseries_stream_demo
```

AWS credentials via `~/.aws/credentials` or add `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` to `.env`.

---

## 9. Run the App

```bash
npm run dev
```

Open `http://localhost:3000`. Click "Start Tracking" to begin sending vehicle data to Kinesis.
