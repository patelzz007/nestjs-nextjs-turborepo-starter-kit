// The rules a multi-channel notification engine applies. The product keeps its categories, channels,
// notification types, templates and stores; the kit keeps the timing, the preference order, the SMS
// cost and caps, the destination key and the delivery outcome.
export * from "./delivery/channel-delivery-outcome";
export * from "./destination/destination-hash";
export * from "./preferences/channel-preferences";
export * from "./schedule/quiet-hours";
export * from "./sms/sms-daily-caps";
export * from "./sms/sms-segments";
