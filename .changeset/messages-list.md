---
"@laylo.com/node": minor
---

Add `messages.list()` for `GET /v1/messages`, which pages through the customer's sent or scheduled segment messages. Exports the `MessagePage`, `MessageSummary`, and `ListMessagesParams` types. Types are regenerated from the current API spec, which adds `revenue` to each `ConversionCount`, `interval` to `ConversionCountsReport`, and an `interval` option (`"day"`, `"week"`, or `"month"`) to `conversions.counts.list()`.
