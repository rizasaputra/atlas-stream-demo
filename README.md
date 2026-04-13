# Vehicle Map Tracker Demo

A simple demo showcasing MongoDB Atlas and AWS integration for real-time vehicle tracking.

## Features

- Real-time vehicle tracking on an interactive map (Amazon Location + MapLibre)
- Vehicle position streaming via Amazon Kinesis → Atlas Stream Processing → MongoDB time series collection
![Vehicle tracking](img/timeseries.gif)

- Geofence breach detection using Atlas Stream Processing tumbling windows
- Email alerts on geofence breaches via Atlas Trigger → EventBridge → Lambda → SES
![Vehicle breach notification email](img/breach.png)

- Nearby breach lookup using MongoDB geospatial queries
![Stream Processor mongosh connection](img/risk.gif)

## Architecture
![Architecture](img/arch.png)


## Setup

See [setup.md](setup.md) for full infrastructure setup instructions.

## Quick Start

```bash
npm install
cp .env.example .env
# fill in .env values (see setup.md)
npm run dev
```

Open `http://localhost:3000`.
