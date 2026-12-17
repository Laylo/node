import { assertBatchSize } from "../core/batch.js";
import { LayloConfigurationError } from "../core/errors.js";
import type { RequestOptions } from "../core/request-options.js";
import { isoTimestamp, type WithDateSignUpBounds } from "../core/time.js";
import type {
  Contact,
  ContactBatch,
  FanActivityPage,
  FanBatchLookupResponse,
  FanLookupResponse,
  FanPage,
  ListFanActivityParams,
  ListFansParams,
  SegmentBreakdownGroupBy,
  SegmentBreakdownResponse,
  SegmentCountResponse,
  SegmentFilters,
  SubscribeFanRequest,
  SubscribeFanResponse,
  SubscriptionBatchCheckResponse,
  SubscriptionCheckResponse,
  UnsubscriptionBatchCheckResponse,
  UnsubscriptionCheckResponse,
} from "../types.js";
import { APIResource, type ResourceContext } from "./base.js";

// `Omit` over a union erases the email/phone discriminant; mapping over each
// member keeps it.
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown
  ? Omit<T, K>
  : never;

// A consent flag can only be `true` for a contact that's given: subscribing
// opts that contact in, so `false` there would be overridden. For a contact
// that isn't given, 0.9.0 allowed any value, so that's kept.
type ConsentFlag<Fan, Channel extends "email" | "phone"> =
  Fan extends Record<Channel, string> ? true : boolean | null;

type WithDeprecatedConsent<Fan> = Fan extends unknown
  ? Fan & {
      /**
       * @deprecated Ignored and not sent. The fan's sign-up time is the time
       * of the call.
       */
      consentGrantedAt?: string | Date | null;
      /**
       * @deprecated Not sent. Subscribing an email always opts it in to email
       * marketing, so `false` next to an `email` throws a
       * `LayloConfigurationError`.
       */
      emailMarketingConsent?: ConsentFlag<Fan, "email">;
      /**
       * @deprecated Not sent. Subscribing a phone always opts it in to SMS
       * marketing, so `false` next to a `phone` throws a
       * `LayloConfigurationError`.
       */
      smsMarketingConsent?: ConsentFlag<Fan, "phone">;
    }
  : never;

/**
 * A fan to subscribe: an `email`, an E.164 `phone`, or both, and optionally a
 * `dropId` to RSVP them to. `consentGrantedAt`, `emailMarketingConsent`, and
 * `smsMarketingConsent` are deprecated: they're accepted so older code still
 * compiles, but the SDK doesn't send them.
 * @see https://developers.laylo.com/api-reference/fans/fans.subscriptions.create
 */
export type SubscribeFanInput = WithDeprecatedConsent<
  DistributiveOmit<
    SubscribeFanRequest,
    "consentGrantedAt" | "emailMarketingConsent" | "smsMarketingConsent"
  >
>;

/**
 * Filters for counting the fans in a segment. Identical to the API's query
 * parameters except the sign-up bounds also accept a `Date`, which is sent as
 * its ISO 8601 string. Leave out `signUpType` to count fans on any channel.
 * @see https://developers.laylo.com/api-reference/fans/fans.segments.list
 */
export type CountFansInput = WithDateSignUpBounds<SegmentFilters>;

/**
 * A segment's filters plus what to group its fans by, and how many places to
 * return.
 * @see https://developers.laylo.com/api-reference/fans/fans.segments.list
 */
export type BreakdownFansInput = CountFansInput & {
  /** Group the fans by `"country"`, `"state"`, or `"city"`. */
  groupBy: SegmentBreakdownGroupBy;
  /** How many places to return, from 1 to 250. Defaults to 25. */
  limit?: number;
};

/**
 * Filters, sort, and paging for listing fans. Identical to the API's query
 * parameters except the sign-up bounds also accept a `Date`, which is sent as
 * its ISO 8601 string.
 * @see https://developers.laylo.com/api-reference/fans/fans.list
 */
export type ListFansInput = WithDateSignUpBounds<ListFansParams>;

// Statically-typed callers serialize an absent optional field as null, so null
// means "not given" just like undefined.
const isGiven = (value: unknown) => value !== undefined && value !== null;

const MAX_BATCH_CONTACTS = 500;

// Enforced for JS callers; TS callers already get this from the union types.
const assertExactlyOneChannel = (contact: {
  email?: string | readonly string[] | null | undefined;
  phone?: string | readonly string[] | null | undefined;
}) => {
  const { email, phone } = contact ?? {};
  if (isGiven(email) === isGiven(phone)) {
    throw new LayloConfigurationError(
      "A contact must carry exactly one of email or phone — pass { email } or { phone }, not both and not neither.",
    );
  }
};

// Only the batch's size is checked; the API validates each entry and names
// the index of a bad one.
const assertContactBatchSize = (contact: Contact | ContactBatch) => {
  const field = isGiven(contact.email) ? "email" : "phone";
  const values = contact[field];
  if (Array.isArray(values)) {
    assertBatchSize(field, values, MAX_BATCH_CONTACTS, "contact");
  }
};

// The API silently drops an empty-string contact, so a fan sent with a real
// email and phone: "" would come back 200 with only the email subscribed.
// Rejecting a blank contact here keeps a both-channels call from quietly
// becoming a one-channel one. Non-strings are left for the API to reject.
const assertAtLeastOneChannel = (fan: {
  email?: string | null | undefined;
  phone?: string | null | undefined;
}) => {
  const { email, phone } = fan ?? {};
  if (!isGiven(email) && !isGiven(phone)) {
    throw new LayloConfigurationError(
      "A fan to subscribe must carry an email, a phone, or both.",
    );
  }
  for (const [field, value] of [
    ["email", email],
    ["phone", phone],
  ] as const) {
    if (typeof value === "string" && value.trim() === "") {
      throw new LayloConfigurationError(
        `A fan's ${field} must not be blank. Leave it out instead.`,
      );
    }
  }
};

const DEPRECATED_CONSENT_FIELDS: readonly string[] = [
  "consentGrantedAt",
  "emailMarketingConsent",
  "smsMarketingConsent",
];

const isSentField = ([field]: [string, unknown]) =>
  !DEPRECATED_CONSENT_FIELDS.includes(field);

const CONSENT_FLAG_CHANNELS = {
  emailMarketingConsent: "email",
  smsMarketingConsent: "phone",
} as const;

// A JavaScript caller can still pass the fan's real "no" next to that
// contact, and subscribing would override it.
const assertNoDeclinedConsent = (fan: Record<string, unknown>) => {
  for (const [flag, channel] of Object.entries(CONSENT_FLAG_CHANNELS)) {
    if (fan[flag] === false && isGiven(fan[channel])) {
      throw new LayloConfigurationError(
        `${flag} is false, but fans.subscribe opts every contact it's given in to marketing, so it would subscribe a ${channel} whose owner declined. Leave the ${channel} out for a fan who didn't consent. ${flag} is deprecated and no longer sent, so remove it once that's done.`,
      );
    }
  }
};

// The API reads a location filter as JSON in the query string, one object per
// repeated key.
const encodeLocations = (locations: SegmentFilters["locations"]) =>
  locations?.map((location) => JSON.stringify(location));

// Every filter is optional, so a misspelled one would otherwise be dropped and
// widen the answer to every fan.
const assertNoUnknownFilters = (unknownFilters: Record<string, unknown>) => {
  const unknownName = Object.keys(unknownFilters).find((name) =>
    isGiven(unknownFilters[name]),
  );
  if (unknownName !== undefined) {
    throw new LayloConfigurationError(`Unknown filter "${unknownName}"`);
  }
};

const toSegmentQuery = ({
  signUpType,
  dropIds,
  excludedDropIds,
  conversionIds,
  excludedConversionIds,
  locations,
  excludedLocations,
  signedUpAfter,
  signedUpBefore,
  ...unknownFilters
}: CountFansInput) => {
  assertNoUnknownFilters(unknownFilters);
  if (isGiven(signUpType) && signUpType !== "sms" && signUpType !== "email") {
    throw new LayloConfigurationError(
      'signUpType must be "sms" or "email", or left out to match fans on any channel',
    );
  }

  return {
    signUpType,
    dropIds,
    excludedDropIds,
    conversionIds,
    excludedConversionIds,
    locations: encodeLocations(locations),
    excludedLocations: encodeLocations(excludedLocations),
    signedUpAfter: isoTimestamp(signedUpAfter, "signedUpAfter"),
    signedUpBefore: isoTimestamp(signedUpBefore, "signedUpBefore"),
  };
};

/**
 * Fan segment reads, exposed as `laylo.fans.segments`.
 * @see https://developers.laylo.com/api-reference/fans/fans.segments.list
 */
export class FanSegments extends APIResource {
  /**
   * Counts the customer's fans matching a set of filters, the way the
   * audience builder on the Laylo dashboard does. `signUpType` picks the
   * contact channel to count, or every fan when it's left out; the other
   * filters narrow by drops purchased, conversions, location, and sign-up
   * time. Array filters match any of their values. An empty array is left out
   * of the request entirely, so it switches that filter off rather than
   * matching no fan.
   * @param filters The segment's filters. Leave them out to count every fan.
   * @param options Per-call overrides.
   * @returns The number of matching fans.
   * @example
   * ```ts
   * const smsFans = await laylo.fans.segments.count({
   *   signUpType: "sms",
   *   dropIds: ["drop_123"],
   *   signedUpAfter: new Date("2026-01-01T00:00:00Z"),
   * });
   * ```
   * @see https://developers.laylo.com/api-reference/fans/fans.segments.list
   */
  async count(
    filters: CountFansInput = {},
    options?: RequestOptions,
  ): Promise<number> {
    const { numberOfFans } = await this.request<SegmentCountResponse>(
      {
        method: "GET",
        path: "/v1/fans/segments",
        query: toSegmentQuery(filters),
      },
      options,
    );
    return numberOfFans;
  }

  /**
   * Counts a segment's fans like `count()`, and breaks them down by where
   * they're located, most fans first. Fans with no known location are in
   * `numberOfFans` but not in the breakdown, and a fan located in several
   * places counts in each. With a `locations` or `excludedLocations` filter,
   * only the places the filter matched are counted. The breakdown is cached
   * for up to an hour.
   * @param input What to group by, the segment's filters, and how many places
   * to return (default 25, up to 250).
   * @param options Per-call overrides.
   * @returns The number of matching fans and the breakdown.
   * @example
   * ```ts
   * const { numberOfFans, breakdown } = await laylo.fans.segments.breakdown({
   *   groupBy: "city",
   *   signUpType: "sms",
   *   limit: 10,
   * });
   * for (const { city, fans, percentage } of breakdown.locations) {
   *   console.log(city, fans, percentage);
   * }
   * ```
   * @see https://developers.laylo.com/api-reference/fans/fans.segments.list
   */
  async breakdown(
    input: BreakdownFansInput,
    options?: RequestOptions,
  ): Promise<SegmentBreakdownResponse> {
    // Without groupBy the API returns a bare count, with no breakdown to read.
    if (!isGiven(input?.groupBy)) {
      throw new LayloConfigurationError(
        'groupBy is required and must be "country", "state", or "city"',
      );
    }

    const { groupBy, limit, ...filters } = input;
    return this.request<SegmentBreakdownResponse>(
      {
        method: "GET",
        path: "/v1/fans/segments",
        query: {
          ...toSegmentQuery(filters),
          groupBy,
          limit,
        },
      },
      options,
    );
  }
}

/**
 * A fan's activity, exposed as `laylo.fans.activity`.
 * @see https://developers.laylo.com/api-reference/fans/fans.activity.list
 */
export class FanActivity extends APIResource {
  /**
   * Lists one fan's activity with the customer, newest first, one page at a
   * time: drop RSVPs, the profile signup, presale codes, store purchases,
   * conversions, and link clicks. Pass `page_info.next_cursor` as `cursor` to
   * get the next page. A malformed `fanRef`, one from another account, and a
   * fan who no longer follows the customer all fail with `NotFoundError`.
   * @param fanRef The fan's `fanRef`, from `laylo.fans.list()` or
   * `laylo.fans.lookup()`.
   * @param params Optional cursor and page size (default 25, up to 100).
   * @param options Per-call overrides.
   * @returns A page of events and its `page_info`.
   * @example
   * ```ts
   * const fanRef = await laylo.fans.lookup({ email: "fan@example.com" });
   * if (fanRef) {
   *   const { data } = await laylo.fans.activity.list(fanRef);
   *   for (const { kind, title, occurredAt } of data.events) {
   *     console.log(occurredAt, kind, title);
   *   }
   * }
   * ```
   * @see https://developers.laylo.com/api-reference/fans/fans.activity.list
   */
  async list(
    fanRef: string,
    params: ListFanActivityParams = {},
    options?: RequestOptions,
  ): Promise<FanActivityPage> {
    // A listed fan's fanRef can be null, which would be sent as "null".
    if (typeof fanRef !== "string" || fanRef.trim() === "") {
      throw new LayloConfigurationError("fanRef must be a non-empty string");
    }

    return this.request<FanActivityPage>(
      {
        method: "GET",
        path: `/v1/fans/${encodeURIComponent(fanRef)}/activity`,
        query: { cursor: params.cursor, limit: params.limit },
      },
      options,
    );
  }
}

/**
 * Fan operations, exposed as `laylo.fans`: listing fans and their activity,
 * looking one up, subscription checks, subscribing a fan, and segment counts.
 * @see https://developers.laylo.com/guides/subscriptions
 */
export class Fans extends APIResource {
  /**
   * Segments: `laylo.fans.segments.count()` and
   * `laylo.fans.segments.breakdown()`.
   */
  readonly segments: FanSegments;

  /** A fan's activity: `laylo.fans.activity.list()`. */
  readonly activity: FanActivity;

  /**
   * @param context The client's shared transport, token provider, and default
   * customer.
   */
  constructor(context: ResourceContext) {
    super(context);
    this.segments = new FanSegments(context);
    this.activity = new FanActivity(context);
  }

  /**
   * Lists the customer's fans, one page at a time, newest join first unless
   * `sort` is `"joinDateAsc"`. It takes the same filters as
   * `laylo.fans.segments.count()`. Emails and phone numbers are masked; use
   * `fanRef` to identify a fan, such as in `laylo.fans.activity.list()`. Pass
   * `page_info.next_cursor` as `cursor`, with the same sort and filters, to
   * get the next page.
   * @param params Optional filters, sort, cursor, and page size (default 50,
   * up to 100).
   * @param options Per-call overrides.
   * @returns A page of fans and its `page_info`.
   * @example
   * ```ts
   * let cursor: string | undefined;
   * do {
   *   const { data, page_info } = await laylo.fans.list({
   *     signUpType: "sms",
   *     cursor,
   *   });
   *   for (const { fanRef, joinedAt, location } of data.fans) {
   *     console.log(fanRef, joinedAt, location?.city);
   *   }
   *   cursor = page_info.next_cursor ?? undefined;
   * } while (cursor);
   * ```
   * @see https://developers.laylo.com/api-reference/fans/fans.list
   */
  async list(
    params: ListFansInput = {},
    options?: RequestOptions,
  ): Promise<FanPage> {
    const { sort, cursor, limit, ...filters } = params;
    return this.request<FanPage>(
      {
        method: "GET",
        path: "/v1/fans",
        query: {
          ...toSegmentQuery(filters),
          sort,
          cursor,
          limit,
        },
      },
      options,
    );
  }

  /**
   * Looks up the `fanRef` of a contact: exactly one of an email address or a
   * phone number in E.164 format. It's null unless the contact currently
   * subscribes to the customer.
   * @param contact The email or phone to look up.
   * @param options Per-call overrides.
   * @returns The fan's `fanRef`, or null.
   * @example
   * ```ts
   * const fanRef = await laylo.fans.lookup({ phone: "+12025550100" });
   * ```
   * @see https://developers.laylo.com/api-reference/fans/fans.lookup
   */
  async lookup(
    contact: Contact,
    options?: RequestOptions,
  ): Promise<string | null>;
  /**
   * Looks up to 500 contacts on one channel in a single request. The answers
   * come back in the same order, one per contact. An invalid entry fails the
   * whole call with `BadRequestError` naming its index. An empty array or more
   * than 500 throws `LayloConfigurationError` before anything is sent.
   * @param contacts The emails or phones to look up.
   * @param options Per-call overrides.
   * @returns Each contact's `fanRef` or null, in request order.
   * @see https://developers.laylo.com/api-reference/fans/fans.lookup
   */
  async lookup(
    contacts: ContactBatch,
    options?: RequestOptions,
  ): Promise<(string | null)[]>;
  /**
   * Looks up one contact or a batch when the caller holds either form.
   * @param contact One contact, or a batch on one channel.
   * @param options Per-call overrides.
   * @returns One answer, or one per contact in request order.
   */
  async lookup(
    contact: Contact | ContactBatch,
    options?: RequestOptions,
  ): Promise<string | null | (string | null)[]>;
  /**
   * @param contact One contact, or a batch on one channel.
   * @param options Per-call overrides.
   * @returns One answer, or one per contact in request order.
   */
  async lookup(
    contact: Contact | ContactBatch,
    options?: RequestOptions,
  ): Promise<string | null | (string | null)[]> {
    assertExactlyOneChannel(contact);
    assertContactBatchSize(contact);
    const { fanRef } = await this.request<
      FanLookupResponse | FanBatchLookupResponse
    >(
      {
        method: "POST",
        path: "/v1/fans/lookup",
        body: contact,
        idempotent: true,
      },
      options,
    );
    return fanRef;
  }

  /**
   * Checks whether a contact currently subscribes to the customer. The contact
   * is exactly one of an email address or a phone number in E.164 format
   * (for example `+12025550100`).
   * @param contact The email or phone to check.
   * @param options Per-call overrides.
   * @returns Whether the contact currently follows the customer.
   * @example
   * ```ts
   * const isSubscribed = await laylo.fans.isSubscribed({ phone: "+12025550100" });
   * ```
   * @see https://developers.laylo.com/api-reference/fans/fans.subscribed.check
   * @see https://developers.laylo.com/guides/subscriptions
   */
  async isSubscribed(
    contact: Contact,
    options?: RequestOptions,
  ): Promise<boolean>;
  /**
   * Checks up to 500 contacts on one channel in a single request: an array of
   * email addresses or an array of E.164 phone numbers. The answers come back
   * in the same order, one per contact. An invalid entry fails the whole call
   * with `BadRequestError` naming its index. An empty array or more than 500
   * throws `LayloConfigurationError` before anything is sent.
   * @param contacts The emails or phones to check.
   * @param options Per-call overrides.
   * @returns Whether each contact currently follows the customer, in request
   * order.
   * @example
   * ```ts
   * const phones = ["+12025550100", "+12025550101"];
   * const answers = await laylo.fans.isSubscribed({ phone: phones });
   * const subscribed = phones.filter((_, index) => answers[index]);
   * ```
   * @see https://developers.laylo.com/api-reference/fans/fans.subscribed.check
   * @see https://developers.laylo.com/guides/subscriptions
   */
  async isSubscribed(
    contacts: ContactBatch,
    options?: RequestOptions,
  ): Promise<boolean[]>;
  /**
   * Checks one contact or a batch when the caller holds either form. Resolves
   * to a `boolean` for one contact and a `boolean[]` for a batch.
   * @param contact One contact, or a batch on one channel.
   * @param options Per-call overrides.
   * @returns One answer, or one per contact in request order.
   */
  async isSubscribed(
    contact: Contact | ContactBatch,
    options?: RequestOptions,
  ): Promise<boolean | boolean[]>;
  /**
   * @param contact One contact, or a batch on one channel.
   * @param options Per-call overrides.
   * @returns One answer, or one per contact in request order.
   */
  async isSubscribed(
    contact: Contact | ContactBatch,
    options?: RequestOptions,
  ): Promise<boolean | boolean[]> {
    assertExactlyOneChannel(contact);
    assertContactBatchSize(contact);
    const { isSubscribed } = await this.request<
      SubscriptionCheckResponse | SubscriptionBatchCheckResponse
    >(
      {
        method: "POST",
        path: "/v1/fans/subscribed",
        body: contact,
        idempotent: true,
      },
      options,
    );
    return isSubscribed;
  }

  /**
   * Checks whether a contact subscribed to the customer at some point and has
   * since unsubscribed. The contact is exactly one of an email address or a
   * phone number in E.164 format (for example `+12025550100`).
   * @param contact The email or phone to check.
   * @param options Per-call overrides.
   * @returns Whether the contact unsubscribed from the customer.
   * @example
   * ```ts
   * const isUnsubscribed = await laylo.fans.isUnsubscribed({ email: "fan@example.com" });
   * ```
   * @see https://developers.laylo.com/api-reference/fans/fans.unsubscribed.check
   * @see https://developers.laylo.com/guides/unsubscribes
   */
  async isUnsubscribed(
    contact: Contact,
    options?: RequestOptions,
  ): Promise<boolean>;
  /**
   * Checks up to 500 contacts on one channel in a single request: an array of
   * email addresses or an array of E.164 phone numbers. The answers come back
   * in the same order, one per contact. An invalid entry fails the whole call
   * with `BadRequestError` naming its index. An empty array or more than 500
   * throws `LayloConfigurationError` before anything is sent.
   * @param contacts The emails or phones to check.
   * @param options Per-call overrides.
   * @returns Whether each contact unsubscribed from the customer, in request
   * order.
   * @example
   * ```ts
   * const emails = ["fan@example.com", "another@example.com"];
   * const answers = await laylo.fans.isUnsubscribed({ email: emails });
   * const unsubscribed = emails.filter((_, index) => answers[index]);
   * ```
   * @see https://developers.laylo.com/api-reference/fans/fans.unsubscribed.check
   * @see https://developers.laylo.com/guides/unsubscribes
   */
  async isUnsubscribed(
    contacts: ContactBatch,
    options?: RequestOptions,
  ): Promise<boolean[]>;
  /**
   * Checks one contact or a batch when the caller holds either form. Resolves
   * to a `boolean` for one contact and a `boolean[]` for a batch.
   * @param contact One contact, or a batch on one channel.
   * @param options Per-call overrides.
   * @returns One answer, or one per contact in request order.
   */
  async isUnsubscribed(
    contact: Contact | ContactBatch,
    options?: RequestOptions,
  ): Promise<boolean | boolean[]>;
  /**
   * @param contact One contact, or a batch on one channel.
   * @param options Per-call overrides.
   * @returns One answer, or one per contact in request order.
   */
  async isUnsubscribed(
    contact: Contact | ContactBatch,
    options?: RequestOptions,
  ): Promise<boolean | boolean[]> {
    assertExactlyOneChannel(contact);
    assertContactBatchSize(contact);
    const { isUnsubscribed } = await this.request<
      UnsubscriptionCheckResponse | UnsubscriptionBatchCheckResponse
    >(
      {
        method: "POST",
        path: "/v1/fans/unsubscribed",
        body: contact,
        idempotent: true,
      },
      options,
    );
    return isUnsubscribed;
  }

  /**
   * Subscribes a fan to the customer. The fan is an email address, an E.164
   * phone number, or both. Given both, each is subscribed and the two records
   * are linked as the same person, each keeping its own id; if only one
   * subscribes, the other comes back in `rejected`. The fan's sign-up time is
   * the time of the call. Pass `dropId` to also RSVP them to one of the
   * customer's drops; an unknown drop fails with `NotFoundError` and writes
   * nothing. Subscribing an already-subscribed fan only refreshes their
   * record, and clears any earlier unsubscribe. A lone phone that opted out
   * by text fails with `ConflictError`, and a contact Laylo declines with a
   * `LayloAPIError` of status `422`; given both contacts, either case comes
   * back in `rejected` instead.
   *
   * This is a write, so a `5xx` response is not retried automatically.
   * @param fan The contact, and optionally a drop to RSVP to.
   * @param options Per-call overrides.
   * @returns `emailFanId` and `phoneFanId` for the contacts subscribed, any
   * contact `rejected` on a partial success, and the RSVP when a `dropId` was
   * given.
   * @example
   * ```ts
   * const { emailFanId, rsvp } = await laylo.fans.subscribe({
   *   email: "fan@example.com",
   *   dropId: "drop_123",
   * });
   * ```
   * @see https://developers.laylo.com/api-reference/fans/fans.subscriptions.create
   * @see https://developers.laylo.com/guides/subscriptions
   */
  async subscribe(
    fan: SubscribeFanInput,
    options?: RequestOptions,
  ): Promise<SubscribeFanResponse> {
    assertAtLeastOneChannel(fan);
    assertNoDeclinedConsent(fan);
    const body = Object.fromEntries(Object.entries(fan).filter(isSentField));
    return this.request<SubscribeFanResponse>(
      {
        method: "POST",
        path: "/v1/fans/subscriptions",
        body,
      },
      options,
    );
  }
}
