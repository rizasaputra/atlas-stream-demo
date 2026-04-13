import { SESClient, SendEmailCommand } from "@aws-sdk/client-ses";

const ses = new SESClient({ region: process.env.AWS_REGION || "ap-southeast-1" });

const SENDER = process.env.SENDER_EMAIL;
const RECIPIENT = process.env.RECIPIENT_EMAIL;

export const handler = async (event) => {
  console.log("Received event:", JSON.stringify(event));

  const breach = event.detail.fullDocument;

  if (!breach || !breach.vehicleId) {
    console.error("No valid breach document in event");
    return { statusCode: 400, body: "Invalid event" };
  }

  const [lng, lat] = breach.location?.coordinates || [null, null];

  const params = {
    Source: SENDER,
    Destination: { ToAddresses: [RECIPIENT] },
    Message: {
      Subject: { Data: `Geofence Breach Alert: ${breach.vehicleId}` },
      Body: {
        Text: {
          Data: [
            `Vehicle ${breach.vehicleId} was outside the geofence.`,
            ``,
            `Window: ${breach.windowStart} to ${breach.windowEnd}`,
            `Last known position: ${lat}, ${lng}`,
          ].join("\n"),
        },
      },
    },
  };

  try {
    await ses.send(new SendEmailCommand(params));
    console.log(`Breach email sent for ${breach.vehicleId}`);
    return { statusCode: 200, body: "Email sent" };
  } catch (err) {
    console.error(`Failed to send email for ${breach.vehicleId}:`, err.message);
    throw err;
  }
};
