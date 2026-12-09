---
"@laylo.com/node": minor
---

Add `messages.list()` for `GET /v1/messages`, which pages through the customer's sent or scheduled segment messages. Exports the `MessagePage`, `MessageSummary`, and `ListMessagesParams` types. Types are regenerated from the current API spec, which adds `revenue` to each `ConversionCount`, `interval` to `ConversionCountsReport`, and `interval` (`"day"`, `"week"`, or `"month"`) and `productId` (one drop and its multidrop stops) options to `conversions.counts.list()`. The `drops.list()` docs now say it returns past drops as well as upcoming ones, which is what the API does.
