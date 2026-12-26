export const JOEL_TRACKER_NAME = "Joel’s payment tracker";

export const TRACKER_CONFIRM_DISCLOSURE =
  "This note goes to your tracker inbox. Choose the payer and check the split there before adding the payment.";

export function trackerTripUrl(tripId: string | undefined) {
  return tripId === "trip-nippon-v3"
    ? "https://joel-trip-payments.netlify.app/t/039d35c1-43c3-402b-8786-1fb84bea5c56"
    : null;
}
