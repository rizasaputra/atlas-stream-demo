# Technology Stack

## Architecture

- Single environment, no separation for development, staging, or production since this is only a very simple demo.
- Non-containerized, designed to run easily from a local laptop or simple EC2 instance

## Core Technologies

### Frontend
- Simple single page website - no framework required

### Backend & Infrastructure
- NodeJS backend to produce event data and feed data to frontend
- Amazon Kinesis to receive event data from backend
- MongoDB Atlas time series collection to store vehicles location and normal collection to store alert
- MongoDB Atlas stream processors to receive streaming data from Amazon Kinesis and output data to vehicle position collection and alert collection
- MongoDB Atlas change stream to detect changes in alert collection and send notification to Amazon Event Bridge
- Amazon Event Bridge integrated with Amazon Lambda and Amazon SES to send email
- Amazon Location to support maps related capabilities

## Common Commands

```bash
# Install dependencies
npm install

# Start development server
npm run dev
```

## Development Principles

- **No over-engineering** - This is a simple demo app. There is no need to do complex engineering, abstraction layer, etc. The simpler the code is, the less dependency to third party framework is, the better.
- **No testing** - We run YOLO mode, to make development fast, and since this is not an important application, we skip any kind of code based testing and just do manual testing.