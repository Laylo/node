---
"@laylo.com/node": minor
---

Add methods for the API's new fan endpoints. `fans.list()` pages through the customer's fans with the segment filters and a join-date sort, `fans.activity.list(fanRef)` pages through one fan's activity, and `fans.lookup(contact)` resolves an email or phone number, or up to 500 of them, to a `fanRef`. `fans.segments.breakdown({ groupBy, ...filters })` counts a segment and breaks it down by country, state, or city.

`signUpType` is now optional in `fans.segments.count()`; leave it out to count fans on every channel. This loosens `SegmentFilters["signUpType"]` to include `undefined`. Since every filter is now optional, `fans.segments.count()` throws `LayloConfigurationError` on a filter name it doesn't know, where it used to ignore it, so a typo can't silently count every fan.
