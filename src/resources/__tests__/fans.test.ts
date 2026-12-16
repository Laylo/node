import { describe, expect, expectTypeOf, it, vi } from "vitest";

import {
  BadRequestError,
  LayloConfigurationError,
  NotFoundError,
  ServerError,
} from "../../core/errors.js";
import type {
  Contact,
  ContactBatch,
  SubscribeFanResponse,
} from "../../types.js";
import {
  Fans,
  type BreakdownFansInput,
  type CountFansInput,
  type SubscribeFanInput,
} from "../fans.js";
import { bodyOf, fakeContext, headersOf, json } from "./harness.js";

describe("Fans", () => {
  describe("isSubscribed", () => {
    it("issues POST /v1/fans/subscribed and unwraps isSubscribed", async () => {
      const { context, apiCalls } = fakeContext(
        [json(200, { isSubscribed: true })],
        { apiKey: "customer-key-1" },
      );

      const isSubscribed = await new Fans(context).isSubscribed({
        email: "fan@example.invalid",
      });

      expect(isSubscribed).toBe(true);
      const [call] = apiCalls();
      expect(call?.url).toBe("https://api.example.test/api/v1/fans/subscribed");
      expect(call?.init.method).toBe("POST");
      expect(call && headersOf(call).get("authorization")).toBe(
        "Bearer integrator-token",
      );
      expect(call && headersOf(call).get("x-api-key")).toBe("customer-key-1");
      expect(bodyOf(call)).toEqual({
        email: "fan@example.invalid",
      });
    });

    it("accepts a phone contact", async () => {
      const { context, apiCalls } = fakeContext(
        [json(200, { isSubscribed: false })],
        { apiKey: "customer-key-1" },
      );

      const isSubscribed = await new Fans(context).isSubscribed({
        phone: "+12025550100",
      });

      expect(isSubscribed).toBe(false);
      const [call] = apiCalls();
      expect(bodyOf(call)).toEqual({
        phone: "+12025550100",
      });
    });

    it("resolves to a boolean, or booleans for an array", () => {
      const { context } = fakeContext([], { apiKey: "customer-key-1" });

      expectTypeOf(
        new Fans(context).isSubscribed({ email: "fan@example.invalid" }),
      ).resolves.toEqualTypeOf<boolean>();
      expectTypeOf(
        new Fans(context).isSubscribed({ email: ["fan@example.invalid"] }),
      ).resolves.toEqualTypeOf<boolean[]>();
      expectTypeOf(
        new Fans(context).isSubscribed({ email: "x" } as
          Contact | ContactBatch),
      ).resolves.toEqualTypeOf<boolean | boolean[]>();
    });

    it("sends an array as-is and returns the answers in order", async () => {
      const { context, apiCalls } = fakeContext(
        [json(200, { isSubscribed: [true, false] })],
        { apiKey: "customer-key-1" },
      );
      const phone = ["+12025550100", "+12025550101"];

      const answers = await new Fans(context).isSubscribed({ phone });

      expect(answers).toEqual([true, false]);
      expect(bodyOf(apiCalls()[0])).toEqual({ phone });
    });

    it("retries a 503 and returns the second response's value", async () => {
      vi.useFakeTimers();
      try {
        const { context } = fakeContext(
          [json(503, {}), json(200, { isSubscribed: true })],
          { apiKey: "customer-key-1" },
        );
        const result = new Fans(context).isSubscribed({
          phone: "+12025550100",
        });

        await vi.runAllTimersAsync();

        await expect(result).resolves.toBe(true);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("isUnsubscribed", () => {
    it("issues POST /v1/fans/unsubscribed and unwraps isUnsubscribed", async () => {
      const { context, apiCalls } = fakeContext(
        [json(200, { isUnsubscribed: true })],
        { apiKey: "customer-key-1" },
      );

      const isUnsubscribed = await new Fans(context).isUnsubscribed({
        phone: "+12025550100",
      });

      expect(isUnsubscribed).toBe(true);
      const [call] = apiCalls();
      expect(call?.url).toBe(
        "https://api.example.test/api/v1/fans/unsubscribed",
      );
      expect(call?.init.method).toBe("POST");
      expect(bodyOf(call)).toEqual({
        phone: "+12025550100",
      });
    });

    it("resolves to a boolean, or booleans for an array", () => {
      const { context } = fakeContext([], { apiKey: "customer-key-1" });

      expectTypeOf(
        new Fans(context).isUnsubscribed({ phone: "+12025550100" }),
      ).resolves.toEqualTypeOf<boolean>();
      expectTypeOf(
        new Fans(context).isUnsubscribed({ phone: ["+12025550100"] }),
      ).resolves.toEqualTypeOf<boolean[]>();
      expectTypeOf(
        new Fans(context).isUnsubscribed({
          phone: ["+12025550100"] as string | string[],
        }),
      ).resolves.toEqualTypeOf<boolean | boolean[]>();
    });

    it("sends an array as-is and returns the answers in order", async () => {
      const { context, apiCalls } = fakeContext(
        [json(200, { isUnsubscribed: [false, true] })],
        { apiKey: "customer-key-1" },
      );
      const email = ["fan@example.invalid", "other@example.invalid"];

      const answers = await new Fans(context).isUnsubscribed({ email });

      expect(answers).toEqual([false, true]);
      expect(bodyOf(apiCalls()[0])).toEqual({ email });
    });
  });

  describe("contact validation", () => {
    it("rejects an empty contact before any request", async () => {
      const { context, calls } = fakeContext([], { apiKey: "customer-key-1" });

      await expect(
        new Fans(context).isSubscribed({} as Contact),
      ).rejects.toThrow(LayloConfigurationError);
      expect(calls).toHaveLength(0);
    });

    it("rejects a contact with both email and phone before any request", async () => {
      const { context, calls } = fakeContext([], { apiKey: "customer-key-1" });

      await expect(
        new Fans(context).isUnsubscribed({
          email: "fan@example.invalid",
          phone: "+12025550100",
        } as unknown as Contact),
      ).rejects.toThrow(/exactly one/i);
      expect(calls).toHaveLength(0);
    });

    it("rejects an empty array before any request", async () => {
      const { context, calls } = fakeContext([], { apiKey: "customer-key-1" });

      await expect(
        new Fans(context).isSubscribed({ phone: [] }),
      ).rejects.toThrow(/phone must contain at least one/);
      expect(calls).toHaveLength(0);
    });

    it("rejects more than 500 contacts before any request", async () => {
      const { context, calls } = fakeContext([], { apiKey: "customer-key-1" });
      const email = Array.from(
        { length: 501 },
        (_, index) => `fan${String(index)}@example.invalid`,
      );

      await expect(new Fans(context).isUnsubscribed({ email })).rejects.toThrow(
        /at most 500 contacts, received 501/,
      );
      expect(calls).toHaveLength(0);
    });

    it("accepts an email contact with phone explicitly null", async () => {
      const { context, apiCalls } = fakeContext(
        [json(200, { isSubscribed: true })],
        { apiKey: "customer-key-1" },
      );
      const contact = { email: "fan@example.invalid", phone: null };

      await new Fans(context).isSubscribed(contact);

      const [call] = apiCalls();
      expect(bodyOf(call)).toEqual(contact);
    });

    it("accepts a phone contact with email explicitly null", async () => {
      const { context, apiCalls } = fakeContext(
        [json(200, { isUnsubscribed: true })],
        { apiKey: "customer-key-1" },
      );
      const contact = { phone: "+12025550100", email: null };

      await new Fans(context).isUnsubscribed(contact);

      const [call] = apiCalls();
      expect(bodyOf(call)).toEqual(contact);
    });

    it("rejects undefined and null contacts before any request", async () => {
      const { context, calls } = fakeContext([], { apiKey: "customer-key-1" });

      await expect(
        new Fans(context).isSubscribed(undefined as unknown as Contact),
      ).rejects.toThrow(LayloConfigurationError);
      await expect(
        new Fans(context).isSubscribed(null as unknown as Contact),
      ).rejects.toThrow(LayloConfigurationError);
      expect(calls).toHaveLength(0);
    });
  });

  describe("segments.count", () => {
    it("issues GET /v1/fans/segments with signUpType and unwraps numberOfFans", async () => {
      const { context, apiCalls } = fakeContext(
        [json(200, { numberOfFans: 42 })],
        { apiKey: "customer-key-1" },
      );

      const count = await new Fans(context).segments.count({
        signUpType: "sms",
      });

      expect(count).toBe(42);
      const [call] = apiCalls();
      expect(call?.url).toBe(
        "https://api.example.test/api/v1/fans/segments?signUpType=sms",
      );
      expect(call?.init.method).toBe("GET");
      expect(call && headersOf(call).get("authorization")).toBe(
        "Bearer integrator-token",
      );
      expect(call && headersOf(call).get("x-api-key")).toBe("customer-key-1");
      expect(call?.init.body).toBeUndefined();
    });

    it("repeats id filters, JSON-encodes locations, and serializes Date bounds", async () => {
      const { context, apiCalls } = fakeContext(
        [json(200, { numberOfFans: 7 })],
        { apiKey: "customer-key-1" },
      );

      await new Fans(context).segments.count({
        signUpType: "email",
        dropIds: ["drop_1", "drop_2"],
        excludedDropIds: ["drop_3"],
        conversionIds: ["conv_1"],
        excludedConversionIds: ["conv_2", "conv_3"],
        locations: [{ country: "US" }, { country: "US", state: "NY" }],
        excludedLocations: [
          { country: "CA", state: "ON", city: "Toronto", radius: 25 },
        ],
        signedUpAfter: new Date("2026-01-01T00:00:00.000Z"),
        signedUpBefore: "2026-09-01T00:00:00Z",
      });

      const [call] = apiCalls();
      const url = new URL(call?.url ?? "");
      expect(url.pathname).toBe("/api/v1/fans/segments");
      expect(url.searchParams.get("signUpType")).toBe("email");
      expect(url.searchParams.getAll("dropIds")).toEqual(["drop_1", "drop_2"]);
      expect(url.searchParams.getAll("excludedDropIds")).toEqual(["drop_3"]);
      expect(url.searchParams.getAll("conversionIds")).toEqual(["conv_1"]);
      expect(url.searchParams.getAll("excludedConversionIds")).toEqual([
        "conv_2",
        "conv_3",
      ]);
      expect(url.searchParams.getAll("locations")).toEqual([
        '{"country":"US"}',
        '{"country":"US","state":"NY"}',
      ]);
      expect(url.searchParams.getAll("excludedLocations")).toEqual([
        '{"country":"CA","state":"ON","city":"Toronto","radius":25}',
      ]);
      expect(url.searchParams.get("signedUpAfter")).toBe(
        "2026-01-01T00:00:00.000Z",
      );
      expect(url.searchParams.get("signedUpBefore")).toBe(
        "2026-09-01T00:00:00Z",
      );
    });

    it("sends no key for an empty id filter", async () => {
      const { context, apiCalls } = fakeContext(
        [json(200, { numberOfFans: 0 })],
        { apiKey: "customer-key-1" },
      );

      await new Fans(context).segments.count({
        signUpType: "sms",
        dropIds: [],
        locations: [],
      });

      const [call] = apiCalls();
      expect(call?.url).toBe(
        "https://api.example.test/api/v1/fans/segments?signUpType=sms",
      );
    });

    it("resolves to a number", () => {
      const { context } = fakeContext([], { apiKey: "customer-key-1" });

      expectTypeOf(
        new Fans(context).segments.count({ signUpType: "sms" }),
      ).resolves.toEqualTypeOf<number>();
    });

    it("counts every fan when called without filters", async () => {
      const { context, apiCalls } = fakeContext(
        [json(200, { numberOfFans: 90 })],
        { apiKey: "customer-key-1" },
      );

      await expect(new Fans(context).segments.count()).resolves.toBe(90);
      expect(apiCalls()[0]?.url).toBe(
        "https://api.example.test/api/v1/fans/segments",
      );
    });

    it("rejects an unknown signUpType before any request", async () => {
      const { context, calls } = fakeContext([], { apiKey: "customer-key-1" });

      await expect(
        new Fans(context).segments.count({
          signUpType: "fax",
        } as unknown as CountFansInput),
      ).rejects.toThrow(/signUpType/);
      expect(calls).toHaveLength(0);
    });

    it("rejects an invalid Date bound before any request", async () => {
      const { context, calls } = fakeContext([], { apiKey: "customer-key-1" });

      await expect(
        new Fans(context).segments.count({
          signUpType: "sms",
          signedUpBefore: new Date("nope"),
        }),
      ).rejects.toThrow(/signedUpBefore/);
      expect(calls).toHaveLength(0);
    });

    it("surfaces a 400 for an inverted sign-up window as BadRequestError", async () => {
      const { context } = fakeContext(
        [
          json(400, {
            error: {
              code: "BAD_REQUEST",
              message:
                "Invalid sign-up date range: 'signedUpAfter' must be before 'signedUpBefore'",
            },
          }),
        ],
        { apiKey: "customer-key-1" },
      );

      const failure: unknown = await new Fans(context).segments
        .count({
          signUpType: "sms",
          signedUpAfter: "2026-09-01T00:00:00Z",
          signedUpBefore: "2026-01-01T00:00:00Z",
        })
        .catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(BadRequestError);
    });

    it("retries a 503 like any other read", async () => {
      vi.useFakeTimers();
      try {
        const { context } = fakeContext(
          [json(503, {}), json(200, { numberOfFans: 3 })],
          { apiKey: "customer-key-1" },
        );
        const result = new Fans(context).segments.count({ signUpType: "sms" });

        await vi.runAllTimersAsync();

        await expect(result).resolves.toBe(3);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("segments.breakdown", () => {
    it("sends groupBy and limit with the filters and returns the full body", async () => {
      const response = {
        numberOfFans: 42,
        breakdown: {
          computedAt: "2026-09-01T00:00:00.000Z",
          groupBy: "state",
          locations: [
            {
              city: null,
              country: "United States",
              fans: 21,
              percentage: 50,
              state: "New York",
            },
          ],
        },
      };
      const { context, apiCalls } = fakeContext([json(200, response)], {
        apiKey: "customer-key-1",
      });

      const segment = await new Fans(context).segments.breakdown({
        groupBy: "state",
        limit: 10,
        signUpType: "sms",
        locations: [{ country: "US" }],
      });

      expect(segment).toEqual(response);
      const url = new URL(apiCalls()[0]?.url ?? "");
      expect(url.pathname).toBe("/api/v1/fans/segments");
      expect(Object.fromEntries(url.searchParams)).toEqual({
        groupBy: "state",
        limit: "10",
        signUpType: "sms",
        locations: '{"country":"US"}',
      });
    });

    it("rejects a missing groupBy before any request", async () => {
      const { context, calls } = fakeContext([], { apiKey: "customer-key-1" });

      await expect(
        new Fans(context).segments.breakdown({} as BreakdownFansInput),
      ).rejects.toThrow(/groupBy/);
      expect(calls).toHaveLength(0);
    });
  });

  describe("list", () => {
    it("issues GET /v1/fans with no query by default and returns the page", async () => {
      const page = {
        data: { fans: [] },
        page_info: { has_more: false, next_cursor: null },
      };
      const { context, apiCalls } = fakeContext([json(200, page)], {
        apiKey: "customer-key-1",
      });

      await expect(new Fans(context).list()).resolves.toEqual(page);
      const [call] = apiCalls();
      expect(call?.url).toBe("https://api.example.test/api/v1/fans");
      expect(call?.init.method).toBe("GET");
    });

    it("sends filters, sort, and paging", async () => {
      const { context, apiCalls } = fakeContext([json(200, {})], {
        apiKey: "customer-key-1",
      });

      await new Fans(context).list({
        signUpType: "email",
        locations: [{ country: "US" }],
        signedUpAfter: new Date("2026-01-01T00:00:00.000Z"),
        sort: "joinDateAsc",
        cursor: "cursor-1",
        limit: 100,
      });

      const url = new URL(apiCalls()[0]?.url ?? "");
      expect(Object.fromEntries(url.searchParams)).toEqual({
        signUpType: "email",
        locations: '{"country":"US"}',
        signedUpAfter: "2026-01-01T00:00:00.000Z",
        sort: "joinDateAsc",
        cursor: "cursor-1",
        limit: "100",
      });
    });
  });

  it("rejects a misspelled filter instead of matching every fan", async () => {
    const { context, calls } = fakeContext([], { apiKey: "customer-key-1" });
    const fans = new Fans(context);
    const misspelled = { signupType: "sms" } as CountFansInput;

    await expect(fans.segments.count(misspelled)).rejects.toThrow(/signupType/);
    await expect(
      fans.segments.breakdown({ ...misspelled, groupBy: "city" }),
    ).rejects.toThrow(/signupType/);
    await expect(fans.list(misspelled)).rejects.toThrow(/signupType/);
    expect(calls).toHaveLength(0);
  });

  describe("activity.list", () => {
    it("issues GET for the encoded fanRef and returns the page", async () => {
      const page = {
        data: { events: [] },
        page_info: { has_more: true, next_cursor: "cursor-2" },
      };
      const { context, apiCalls } = fakeContext([json(200, page)], {
        apiKey: "customer-key-1",
      });

      await expect(
        new Fans(context).activity.list("a/b", {
          cursor: "cursor-1",
          limit: 10,
        }),
      ).resolves.toEqual(page);
      const [call] = apiCalls();
      expect(call?.url).toBe(
        "https://api.example.test/api/v1/fans/a%2Fb/activity?cursor=cursor-1&limit=10",
      );
      expect(call?.init.method).toBe("GET");
    });

    it("rejects a null or blank fanRef before any request", async () => {
      const { context, calls } = fakeContext([], { apiKey: "customer-key-1" });
      const { activity } = new Fans(context);

      await expect(activity.list(null as unknown as string)).rejects.toThrow(
        LayloConfigurationError,
      );
      await expect(activity.list(" ")).rejects.toThrow(LayloConfigurationError);
      expect(calls).toHaveLength(0);
    });
  });

  describe("lookup", () => {
    it("issues POST /v1/fans/lookup and unwraps fanRef", async () => {
      const { context, apiCalls } = fakeContext(
        [json(200, { fanRef: "fan-ref-1" })],
        { apiKey: "customer-key-1" },
      );

      await expect(
        new Fans(context).lookup({ email: "fan@example.invalid" }),
      ).resolves.toBe("fan-ref-1");
      const [call] = apiCalls();
      expect(call?.url).toBe("https://api.example.test/api/v1/fans/lookup");
      expect(call?.init.method).toBe("POST");
      expect(bodyOf(call)).toEqual({ email: "fan@example.invalid" });
    });

    it("returns a batch's answers in order", async () => {
      const { context } = fakeContext(
        [json(200, { fanRef: ["fan-ref-1", null] })],
        { apiKey: "customer-key-1" },
      );

      const fanRefs = await new Fans(context).lookup({
        phone: ["+12025550100", "+12025550101"],
      });

      expectTypeOf(fanRefs).toEqualTypeOf<(string | null)[]>();
      expect(fanRefs).toEqual(["fan-ref-1", null]);
    });

    it("rejects more than 500 contacts before any request", async () => {
      const { context, calls } = fakeContext([], { apiKey: "customer-key-1" });

      await expect(
        new Fans(context).lookup({
          email: Array.from({ length: 501 }, () => "fan@example.invalid"),
        }),
      ).rejects.toThrow(LayloConfigurationError);
      expect(calls).toHaveLength(0);
    });

    it("retries a 503, since a lookup only reads", async () => {
      vi.useFakeTimers();
      try {
        const { context } = fakeContext(
          [json(503, {}), json(200, { fanRef: null })],
          { apiKey: "customer-key-1" },
        );
        const lookup = new Fans(context).lookup({ phone: "+12025550100" });

        await vi.runAllTimersAsync();

        await expect(lookup).resolves.toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("subscribe", () => {
    const subscribed: SubscribeFanResponse = {
      emailFanId: "fan_123",
      subscribed: true,
    };

    it("POSTs /v1/fans/subscriptions for an email fan and returns the full body", async () => {
      const { context, apiCalls } = fakeContext([json(200, subscribed)], {
        apiKey: "customer-key-1",
      });

      const result = await new Fans(context).subscribe({
        email: "fan@example.invalid",
      });

      expect(result).toEqual(subscribed);
      expectTypeOf(result).toEqualTypeOf<SubscribeFanResponse>();
      const [call] = apiCalls();
      expect(call?.url).toBe(
        "https://api.example.test/api/v1/fans/subscriptions",
      );
      expect(call?.init.method).toBe("POST");
      expect(call && headersOf(call).get("authorization")).toBe(
        "Bearer integrator-token",
      );
      expect(call && headersOf(call).get("x-api-key")).toBe("customer-key-1");
      expect(bodyOf(call)).toEqual({ email: "fan@example.invalid" });
    });

    it("drops the deprecated consent fields and passes dropId through", async () => {
      const withRsvp: SubscribeFanResponse = {
        phoneFanId: "fan_456",
        rsvp: { dropId: "drop_123", status: "confirmed" },
        subscribed: true,
      };
      const { context, apiCalls } = fakeContext([json(200, withRsvp)], {
        apiKey: "customer-key-1",
      });

      const result = await new Fans(context).subscribe({
        phone: "+12025550100",
        smsMarketingConsent: true,
        consentGrantedAt: new Date("not a date"),
        dropId: "drop_123",
      });

      expect(result.rsvp).toEqual({ dropId: "drop_123", status: "confirmed" });
      expect(bodyOf(apiCalls()[0])).toEqual({
        phone: "+12025550100",
        dropId: "drop_123",
      });
    });

    it.each([
      ["emailMarketingConsent", { email: "fan@example.invalid" }],
      ["smsMarketingConsent", { phone: "+12025550100" }],
    ])("refuses %s: false before any request", async (flag, contact) => {
      const { context, calls } = fakeContext([], {
        apiKey: "customer-key-1",
      });

      const fan = { ...contact, [flag]: false } as unknown as SubscribeFanInput;
      await expect(new Fans(context).subscribe(fan)).rejects.toThrow(
        new RegExp(`^${flag} is false`),
      );
      expect(calls).toHaveLength(0);
    });

    it("allows smsMarketingConsent: false for an email-only fan", async () => {
      const { context, apiCalls } = fakeContext(
        [json(200, { emailFanId: "fan_123", subscribed: true })],
        { apiKey: "customer-key-1" },
      );

      await new Fans(context).subscribe({
        email: "fan@example.invalid",
        emailMarketingConsent: true,
        smsMarketingConsent: false,
      });

      expect(bodyOf(apiCalls()[0])).toEqual({ email: "fan@example.invalid" });
    });

    it("rejects a fan with neither email nor phone before any request", async () => {
      const { context, calls } = fakeContext([], { apiKey: "customer-key-1" });

      await expect(
        new Fans(context).subscribe({
          dropId: "drop_123",
        } as unknown as SubscribeFanInput),
      ).rejects.toThrow(LayloConfigurationError);
      expect(calls).toHaveLength(0);
    });

    it("sends email and phone together and returns both fan ids", async () => {
      const both: SubscribeFanResponse = {
        emailFanId: "fan_123",
        phoneFanId: "fan_456",
        subscribed: true,
      };
      const { context, apiCalls } = fakeContext([json(200, both)], {
        apiKey: "customer-key-1",
      });

      const result = await new Fans(context).subscribe({
        email: "fan@example.invalid",
        phone: "+12025550100",
      });

      expect(bodyOf(apiCalls()[0])).toEqual({
        email: "fan@example.invalid",
        phone: "+12025550100",
      });
      expect(result).toEqual(both);
    });

    it("rejects a blank contact next to a real one before any request", async () => {
      const { context, calls } = fakeContext([], { apiKey: "customer-key-1" });

      await expect(
        new Fans(context).subscribe({
          email: "fan@example.invalid",
          phone: "  ",
        }),
      ).rejects.toThrow(/phone must not be blank/);
      expect(calls).toHaveLength(0);
    });

    it("leaves a non-string contact for the API to reject", async () => {
      const { context, apiCalls } = fakeContext(
        [
          json(400, {
            error: { code: "BAD_REQUEST", message: "Invalid 'phone'" },
          }),
        ],
        { apiKey: "customer-key-1" },
      );

      await expect(
        new Fans(context).subscribe({
          phone: 12025550100,
        } as unknown as SubscribeFanInput),
      ).rejects.toBeInstanceOf(BadRequestError);
      expect(apiCalls()).toHaveLength(1);
    });

    it("accepts the other channel explicitly null", async () => {
      const { context, apiCalls } = fakeContext([json(200, subscribed)], {
        apiKey: "customer-key-1",
      });

      await new Fans(context).subscribe({
        email: "fan@example.invalid",
        phone: null,
      });

      expect(bodyOf(apiCalls()[0])).toEqual({
        email: "fan@example.invalid",
        phone: null,
      });
    });

    it("surfaces an unknown dropId as NotFoundError", async () => {
      const { context } = fakeContext(
        [
          json(404, {
            error: { code: "NOT_FOUND", message: "Drop not found" },
          }),
        ],
        { apiKey: "customer-key-1" },
      );

      const failure: unknown = await new Fans(context)
        .subscribe({
          email: "fan@example.invalid",
          dropId: "drop_missing",
        })
        .catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(NotFoundError);
    });

    it("does not replay a 503 because the write is not idempotent", async () => {
      const { context, apiCalls } = fakeContext(
        [
          json(503, {
            error: { code: "SERVICE_UNAVAILABLE", message: "try later" },
          }),
          json(200, subscribed),
        ],
        { apiKey: "customer-key-1" },
      );

      const failure: unknown = await new Fans(context)
        .subscribe({ email: "fan@example.invalid" })
        .catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(ServerError);
      expect(apiCalls()).toHaveLength(1);
    });
  });
});
