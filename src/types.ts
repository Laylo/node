import type { operations } from "./generated/openapi.js";

type JsonOf<Payload> = Payload extends {
  content: { "application/json": infer Body };
}
  ? Body
  : never;

type SuccessJson<Operation> = Operation extends {
  responses: { 200: infer Response };
}
  ? JsonOf<Response>
  : never;

type RequestJson<Operation> = Operation extends { requestBody?: infer Body }
  ? JsonOf<NonNullable<Body>>
  : never;

/**
 * A drop with its lifecycle state and RSVP count. Timestamps are Unix epoch
 * milliseconds.
 * @see https://developers.laylo.com/records/drop
 */
export type Drop = SuccessJson<operations["drops.list"]>[number];

/**
 * A conversion a fan can execute on a customer's account, identified by an
 * action and name.
 * @see https://developers.laylo.com/records/conversion
 */
export type Conversion = SuccessJson<operations["conversions.list"]>[number];

/**
 * The action a conversion represents, as a string literal union.
 * @see https://developers.laylo.com/records/conversion-action
 */
export type ConversionAction = Conversion["action"];

/**
 * A conversion event as acknowledged by the track endpoint.
 * @see https://developers.laylo.com/records/tracked-conversion
 */
export type TrackedConversion = SuccessJson<
  operations["conversions.track"]
>["tracked"];

/**
 * The contact details a tracked conversion was attributed to.
 * @see https://developers.laylo.com/records/conversion-subject
 */
export type ConversionSubject = TrackedConversion["user"];

type ContactCheckRequest = RequestJson<operations["fans.subscribed.check"]>;

type Channel<Field, Batch extends boolean> = Batch extends true
  ? Readonly<Extract<Field, unknown[]>>
  : Extract<Field, string>;

type ContactWith<Batch extends boolean> =
  ContactCheckRequest extends infer Member
    ? Member extends { email: unknown }
      ? { email: Channel<Member["email"], Batch>; phone?: null }
      : Member extends { phone: unknown }
        ? { email?: null; phone: Channel<Member["phone"], Batch> }
        : never
    : never;

/**
 * A single contact channel: exactly one of an email address or an E.164
 * phone number.
 * @see https://developers.laylo.com/api-reference/fans/fans.subscribed.check
 */
export type Contact = ContactWith<false>;

/**
 * A batch of contacts on one channel: exactly one of an array of 1 to 500
 * email addresses or an array of 1 to 500 E.164 phone numbers.
 * @see https://developers.laylo.com/api-reference/fans/fans.subscribed.check
 */
export type ContactBatch = ContactWith<true>;

/**
 * Request body for tracking a conversion event.
 * @see https://developers.laylo.com/api-reference/conversions/conversions.track
 */
export type TrackConversionRequest = RequestJson<
  operations["conversions.track"]
>;

/**
 * Query parameters accepted when listing conversions.
 * @see https://developers.laylo.com/api-reference/conversions/conversions.list
 */
export type ListConversionsParams = NonNullable<
  operations["conversions.list"]["parameters"]["query"]
>;

/**
 * Response confirming the customer resolved: `apiKeyStatus` is `"valid"` when
 * a key was checked, or `"not_provided"` for a customer named by `creatorId`.
 * @see https://developers.laylo.com/api-reference/users/keys.verify
 */
export type VerifyKeyResponse = SuccessJson<operations["keys.verify"]>;

/**
 * Response carrying a bearer token minted from an API key.
 * @see https://developers.laylo.com/api-reference/auth/auth.token.create
 */
export type TokenResponse = SuccessJson<operations["auth.token.create"]>;

/**
 * Response acknowledging a tracked conversion event.
 * @see https://developers.laylo.com/api-reference/conversions/conversions.track
 */
export type TrackConversionResponse = SuccessJson<
  operations["conversions.track"]
>;

type SubscriptionCheckJson = SuccessJson<operations["fans.subscribed.check"]>;

type UnsubscriptionCheckJson = SuccessJson<
  operations["fans.unsubscribed.check"]
>;

/**
 * Response reporting whether a contact currently subscribes to the customer.
 * @see https://developers.laylo.com/api-reference/fans/fans.subscribed.check
 */
export type SubscriptionCheckResponse = {
  isSubscribed: Extract<SubscriptionCheckJson["isSubscribed"], boolean>;
};

/**
 * Response reporting whether each contact in a batch currently subscribes to
 * the customer, in request order.
 * @see https://developers.laylo.com/api-reference/fans/fans.subscribed.check
 */
export type SubscriptionBatchCheckResponse = {
  isSubscribed: Extract<SubscriptionCheckJson["isSubscribed"], boolean[]>;
};

/**
 * Response reporting whether a contact unsubscribed from the customer.
 * @see https://developers.laylo.com/api-reference/fans/fans.unsubscribed.check
 */
export type UnsubscriptionCheckResponse = {
  isUnsubscribed: Extract<UnsubscriptionCheckJson["isUnsubscribed"], boolean>;
};

/**
 * Response reporting whether each contact in a batch unsubscribed from the
 * customer, in request order.
 * @see https://developers.laylo.com/api-reference/fans/fans.unsubscribed.check
 */
export type UnsubscriptionBatchCheckResponse = {
  isUnsubscribed: Extract<UnsubscriptionCheckJson["isUnsubscribed"], boolean[]>;
};

type QueryOf<Operation> = Operation extends {
  parameters: { query?: infer Query };
}
  ? NonNullable<Query>
  : never;

/**
 * A customer account under the integrator's own Laylo account. Its `id` is
 * the value `forCustomer({ creatorId })` accepts. Contact details are never
 * returned.
 * @see https://developers.laylo.com/api-reference/users/customers.list
 */
export type CustomerAccount = SuccessJson<operations["customers.list"]>[number];

/**
 * Conversion event counts and recorded revenue per action over a reporting
 * window, with a series for each action bucketed by `interval`.
 * @see https://developers.laylo.com/api-reference/conversions/conversions.counts.list
 */
export type ConversionCountsReport = SuccessJson<
  operations["conversions.counts.list"]
>;

/**
 * Conversion events for one action across the reporting window. Counts are
 * events, not distinct fans. `revenue` is the order value recorded, keyed by
 * ISO 4217 currency code and net of refunds; it is empty when none was
 * recorded.
 * @see https://developers.laylo.com/api-reference/conversions/conversions.counts.list
 */
export type ConversionCount = ConversionCountsReport["counts"][number];

/**
 * The number of conversion events counted in one bucket of the window: a
 * day, week, or month, per the report's `interval`.
 * @see https://developers.laylo.com/api-reference/conversions/conversions.counts.list
 */
export type ConversionCountBucket = ConversionCount["series"][number];

/**
 * Query parameters accepted when listing conversion counts.
 * @see https://developers.laylo.com/api-reference/conversions/conversions.counts.list
 */
export type ListConversionCountsParams = QueryOf<
  operations["conversions.counts.list"]
>;

type SegmentQuery = QueryOf<operations["fans.segments.list"]>;

/**
 * The filters picking the fans in a segment. All are optional, and leaving out
 * `signUpType` matches fans on any channel.
 * @see https://developers.laylo.com/api-reference/fans/fans.segments.list
 */
export type SegmentFilters = Omit<SegmentQuery, "groupBy" | "limit">;

/**
 * What a segment breakdown groups fans by: `"country"`, `"state"`, or
 * `"city"`.
 * @see https://developers.laylo.com/records/segment-breakdown
 */
export type SegmentBreakdownGroupBy = NonNullable<SegmentQuery["groupBy"]>;

/**
 * A location a segment can be filtered by: a country, a state within one, or
 * a city with an optional radius.
 * @see https://developers.laylo.com/api-reference/fans/fans.segments.list
 */
export type SegmentLocation = NonNullable<SegmentFilters["locations"]>[number];

type SegmentJson = SuccessJson<operations["fans.segments.list"]>;

/**
 * Response carrying the number of fans matching a segment's filters.
 * @see https://developers.laylo.com/api-reference/fans/fans.segments.list
 */
export type SegmentCountResponse = Pick<SegmentJson, "numberOfFans">;

/**
 * Where a segment's fans are located, most fans first. Breakdowns are cached
 * for up to an hour; `computedAt` says when this one was calculated.
 * @see https://developers.laylo.com/records/segment-breakdown
 */
export type SegmentBreakdown = NonNullable<SegmentJson["breakdown"]>;

/**
 * One place in a segment breakdown, with the number of fans there and their
 * `percentage` of the segment.
 * @see https://developers.laylo.com/records/segment-location
 */
export type SegmentBreakdownLocation = SegmentBreakdown["locations"][number];

/**
 * Response carrying the number of fans matching a segment's filters and where
 * they are located.
 * @see https://developers.laylo.com/api-reference/fans/fans.segments.list
 */
export type SegmentBreakdownResponse = SegmentCountResponse & {
  breakdown: SegmentBreakdown;
};

/**
 * Query for listing fans: the segment filters, a `sort` by join date, a
 * `cursor` from a previous page, and a page `limit` of up to 100.
 * @see https://developers.laylo.com/api-reference/fans/fans.list
 */
export type ListFansParams = QueryOf<operations["fans.list"]>;

/**
 * A page of the customer's fans: `data.fans` and `page_info`. Pass
 * `page_info.next_cursor` as `cursor` to get the next page; it is null on the
 * last one.
 * @see https://developers.laylo.com/api-reference/fans/fans.list
 */
export type FanPage = SuccessJson<operations["fans.list"]>;

/**
 * One of the customer's fans. Email and phone are masked, and `fanRef` is an
 * opaque id that only works on this customer's account.
 * @see https://developers.laylo.com/records/listed-fan
 */
export type ListedFan = FanPage["data"]["fans"][number];

/**
 * Query for listing a fan's activity: a `cursor` from a previous page and a
 * page `limit` of up to 100.
 * @see https://developers.laylo.com/api-reference/fans/fans.activity.list
 */
export type ListFanActivityParams = QueryOf<operations["fans.activity.list"]>;

/**
 * A page of one fan's activity: `data.events` and `page_info`. Pass
 * `page_info.next_cursor` as `cursor` to get the next page; it is null on the
 * last one.
 * @see https://developers.laylo.com/api-reference/fans/fans.activity.list
 */
export type FanActivityPage = SuccessJson<operations["fans.activity.list"]>;

/**
 * One event in a fan's activity with the customer, such as a drop RSVP, a
 * conversion, or a link click.
 * @see https://developers.laylo.com/records/fan-event
 */
export type FanEvent = FanActivityPage["data"]["events"][number];

type FanLookupJson = SuccessJson<operations["fans.lookup"]>;

/**
 * Response carrying a contact's `fanRef`, or null when the contact doesn't
 * currently subscribe to the customer.
 * @see https://developers.laylo.com/api-reference/fans/fans.lookup
 */
export type FanLookupResponse = {
  fanRef: Exclude<FanLookupJson["fanRef"], unknown[]>;
};

/**
 * Response carrying the `fanRef` of each contact in a batch, in request order,
 * with null for a contact that doesn't currently subscribe.
 * @see https://developers.laylo.com/api-reference/fans/fans.lookup
 */
export type FanBatchLookupResponse = {
  fanRef: Extract<FanLookupJson["fanRef"], unknown[]>;
};

/**
 * Request body for subscribing a fan: an email address, an E.164 phone
 * number, or both, and optionally a `dropId` to RSVP them to.
 * @see https://developers.laylo.com/api-reference/fans/fans.subscriptions.create
 */
export type SubscribeFanRequest = RequestJson<
  operations["fans.subscriptions.create"]
>;

/**
 * Response acknowledging a subscribed fan. `emailFanId` and `phoneFanId` are
 * each present only for a contact that subscribed, `rejected` lists a contact
 * that didn't when the other one did, and `rsvp` is present only when the
 * request named a `dropId`.
 * @see https://developers.laylo.com/api-reference/fans/fans.subscriptions.create
 */
export type SubscribeFanResponse = SuccessJson<
  operations["fans.subscriptions.create"]
>;

/**
 * Request body for sending an SMS: the `message` text and `to`, one E.164
 * phone number or an array of up to 200.
 * @see https://developers.laylo.com/api-reference/messages/messages.sms.send
 */
export type SendSmsRequest = RequestJson<operations["messages.sms.send"]>;

/**
 * Response reporting how many messages were queued and which recipients were
 * skipped, by their index in `to`.
 * @see https://developers.laylo.com/api-reference/messages/messages.sms.send
 */
export type SendSmsResponse = SuccessJson<operations["messages.sms.send"]>;

/**
 * A recipient that was not texted: its zero-based index in `to` and why.
 * @see https://developers.laylo.com/records/skipped-recipient
 */
export type SkippedRecipient = SendSmsResponse["skipped"][number];

/**
 * Request body for messaging a fan segment now: the `message`, the `segment`
 * to send it to, the `timezone` the message is written in, and `email` for
 * an email segment.
 * @see https://developers.laylo.com/api-reference/messages/messages.segments.send
 */
export type SendSegmentMessageRequest = RequestJson<
  operations["messages.segments.send"]
>;

/**
 * Request body for scheduling a message to a fan segment: the send-now body
 * plus `sendAt`, a local date and time in `timezone` with no offset.
 * @see https://developers.laylo.com/api-reference/messages/messages.segments.schedule
 */
export type ScheduleSegmentMessageRequest = RequestJson<
  operations["messages.segments.schedule"]
>;

/**
 * The filters picking which fans a segment message goes to. The same filters
 * a segment count takes.
 * @see https://developers.laylo.com/guides/segment-messages
 */
export type MessageSegment = SendSegmentMessageRequest["segment"];

/**
 * The email details an `"email"` segment message needs: a `subject`, and
 * optionally a main button as `ctaUrl` and `ctaText`, sent together.
 * @see https://developers.laylo.com/guides/segment-messages
 */
export type SegmentMessageEmail = NonNullable<
  SendSegmentMessageRequest["email"]
>;

/**
 * An IANA time zone a segment message can be written or scheduled in.
 * @see https://developers.laylo.com/guides/segment-messages
 */
export type SegmentMessageTimezone = SendSegmentMessageRequest["timezone"];

/**
 * A message to a fan segment: its `id` (null for a dry run), when Laylo will
 * send it (`sendAt`, ISO 8601 UTC), a human-readable `note`, and the
 * `estimate` of what it costs.
 * @see https://developers.laylo.com/records/segment-message
 */
export type SegmentMessage = SuccessJson<operations["messages.segments.send"]>;

/**
 * What a segment message is expected to cost, from the fans who match the
 * segment at the time of the request: recipients and credits per channel,
 * the total in credits and US dollars, and a `disclaimer` to show alongside.
 * `costUsd` doesn't subtract free or prepaid credits, and fans with both a
 * phone number and an email address are counted under `emails` as well as a
 * text channel, so it errs high.
 * @see https://developers.laylo.com/records/segment-message-estimate
 */
export type SegmentMessageEstimate = SegmentMessage["estimate"];

/**
 * A page of the customer's segment messages: `data.messages` and
 * `page_info`. Pass `page_info.next_cursor` as `cursor` to get the next page;
 * it is null on the last one.
 * @see https://developers.laylo.com/api-reference/messages/messages.list
 */
export type MessagePage = SuccessJson<operations["messages.list"]>;

/**
 * One segment message the customer sent or scheduled. Pass its `id` to the
 * message analytics endpoint for its results. `sendAt` and `createdAt` are
 * Unix epoch milliseconds.
 * @see https://developers.laylo.com/records/message-summary
 */
export type MessageSummary = MessagePage["data"]["messages"][number];

/**
 * Query for listing messages: `status` (`"sent"`, the default, or
 * `"scheduled"`), a `cursor` from a previous page, and a page `limit` of up
 * to 200.
 * @see https://developers.laylo.com/api-reference/messages/messages.list
 */
export type ListMessagesParams = QueryOf<operations["messages.list"]>;

/**
 * Message credits a customer used over a window of UTC days, per channel,
 * with a series bucketed by day, week, or month. Priced at the customer's
 * current `rates`. It is usage, not an invoice: the window isn't tied to the
 * billing period, and prepaid and free credits aren't applied.
 * @see https://developers.laylo.com/records/credit-usage-report
 */
export type CreditUsageReport = SuccessJson<operations["billing.usage.get"]>;

/**
 * A credit usage report for a set of drops and segment messages, summed
 * together, plus the de-duplicated `productIds` that were summed. A drop
 * includes its sub-drops.
 * @see https://developers.laylo.com/records/credit-usage-by-product-report
 */
export type CreditUsageByProductReport = SuccessJson<
  operations["billing.usage.products.get"]
>;

/**
 * The customer's current prices: credits per billed unit on each channel, and
 * credits per US dollar.
 * @see https://developers.laylo.com/records/credit-usage-report
 */
export type CreditRates = CreditUsageReport["rates"];

/**
 * Credit usage across a whole window: totals and a breakdown per channel.
 * `count` and `credits` add up exactly; `costUsd` is rounded to the cent, so
 * it can differ from the sum of its parts by a few cents.
 * @see https://developers.laylo.com/records/credit-usage
 */
export type CreditUsage = CreditUsageReport["total"];

/**
 * Credit usage for one day, week, or month of the window, starting at
 * `start` (`YYYY-MM-DD`).
 * @see https://developers.laylo.com/records/credit-usage-bucket
 */
export type CreditUsageBucket = CreditUsageReport["series"][number];

/**
 * A channel credits are counted on, such as `"domesticSms"` or `"emails"`.
 * International SMS includes WhatsApp text messages.
 * @see https://developers.laylo.com/records/credit-usage
 */
export type CreditChannel = keyof CreditUsage["channels"];

/**
 * Billed units, credits, and cost on one channel. `count` is billed units,
 * not messages: most texts count once per segment.
 * @see https://developers.laylo.com/records/channel-credit-usage
 */
export type ChannelCreditUsage = CreditUsage["channels"][CreditChannel];

/**
 * How a credit usage series is bucketed: `"day"`, `"week"` (starting Monday),
 * or `"month"`.
 * @see https://developers.laylo.com/api-reference/billing/billing.usage.get
 */
export type CreditUsageInterval = CreditUsageReport["interval"];

/**
 * Query parameters accepted when getting credit usage.
 * @see https://developers.laylo.com/api-reference/billing/billing.usage.get
 */
export type GetCreditUsageParams = QueryOf<operations["billing.usage.get"]>;

/**
 * Query parameters accepted when getting credit usage for products. The SDK
 * takes `productId` as a `productIds` array.
 * @see https://developers.laylo.com/api-reference/billing/billing.usage.products.get
 */
export type GetProductCreditUsageParams = QueryOf<
  operations["billing.usage.products.get"]
>;
