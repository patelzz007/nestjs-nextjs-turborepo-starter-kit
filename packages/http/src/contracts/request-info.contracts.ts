// ============================================
// contracts/request-info.contracts.ts - the vocabularies the request-info readers answer in
// ============================================
// Zod only, so a browser or mobile bundle can show an address class or a device type (`@kit/http/contracts`). A
// product that stores them mirrors these values in its own database enum.
//
// Design: Value Objects (closed enums); ISP — no Node or NestJS code on this entry.

import { z } from "zod";

/** Address class of a client IP, after the IANA special-purpose registries (anything else is `PUBLIC`). */
export const IpAddressScopeSchema = z.enum(["PUBLIC", "PRIVATE", "LOOPBACK", "LINK_LOCAL", "SHARED", "DOCUMENTATION", "MULTICAST", "RESERVED"]);

/** One address class. */
export type IpAddressScope = z.output<typeof IpAddressScopeSchema>;

/** What kind of device a User-Agent describes. */
export const DeviceTypeSchema = z.enum(["DESKTOP", "MOBILE", "TABLET", "BOT", "UNKNOWN"]);

/** One device type. */
export type DeviceType = z.output<typeof DeviceTypeSchema>;
