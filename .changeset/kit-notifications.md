---
"@kit/notifications": minor
---

New kit `@kit/notifications` (A-18): the rules of a multi-channel notification engine — `ChannelPreferences` (mandatory lock → tenant override → platform preference → product default, generic over a product's own categories and channels), quiet hours and digest timing in the person's IANA time zone, SMS segment counting, a country allow-list and `SmsDailyCaps` (daily per-number and per-tenant caps over `@kit/rate-limit`, failing closed), `destinationHash`, and `channelDeliveryOutcome` (one provider answer → sent / provider off / dead destination / retry while attempts remain / failed). The catalogue, templates, stores, fan-out and delivery workers stay in the product.
