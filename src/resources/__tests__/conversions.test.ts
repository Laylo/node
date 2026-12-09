import { describe, expect, expectTypeOf, it, vi } from "vitest";

import { BadRequestError, LayloConfigurationError } from "../../core/errors.js";
import type {
  Conversion,
  ConversionCountsReport,
  TrackConversionResponse,
} from "../../types.js";
import { Conversions } from "../conversions.js";
import { bodyOf, fakeContext, headersOf, json } from "./harness.js";

const conversion = (overrides: Partial<Conversion> = {}): Conversion => ({
  action: "PURCHASE",
  id: "creator_123:PURCHASE:vip_ticket",
  name: "VIP ticket",
  ...overrides,
});

describe("Conversions", () => {
  describe("list", () => {
    it("issues GET /v1/conversions with no query when called bare", async () => {
      const { context, apiCalls } = fakeContext([json(200, [conversion()])], {
        apiKey: "customer-key-1",
      });

      const conversions = await new Conversions(context).list();

      expect(conversions).toEqual([conversion()]);
      expectTypeOf(conversions).toEqualTypeOf<Conversion[]>();
      const [call] = apiCalls();
      expect(call?.url).toBe("https://api.example.test/api/v1/conversions");
      expect(call?.init.method).toBe("GET");
      expect(call && headersOf(call).get("x-api-key")).toBe("customer-key-1");
      expect(call?.init.body).toBeUndefined();
    });

    it("sends a single action as one query key", async () => {
      const { context, apiCalls } = fakeContext([json(200, [])], {
        apiKey: "customer-key-1",
      });

      await new Conversions(context).list({
        action: "PURCHASE",
        relatedProductId: "drop_123",
      });

      const [call] = apiCalls();
      expect(call?.url).toBe(
        "https://api.example.test/api/v1/conversions?action=PURCHASE&relatedProductId=drop_123",
      );
    });

    it("repeats the action key for an array", async () => {
      const { context, apiCalls } = fakeContext([json(200, [])], {
        apiKey: "customer-key-1",
      });

      await new Conversions(context).list({
        action: ["PURCHASE", "RSVP"],
      });

      const [call] = apiCalls();
      expect(call?.url).toBe(
        "https://api.example.test/api/v1/conversions?action=PURCHASE&action=RSVP",
      );
    });

    it("rejects an empty action array before any request", async () => {
      const { context, apiCalls } = fakeContext([], {
        apiKey: "customer-key-1",
      });

      const failure: unknown = await new Conversions(context)
        .list({ action: [] })
        .catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(LayloConfigurationError);
      expect(apiCalls()).toHaveLength(0);
    });
  });

  describe("counts.list", () => {
    const report: ConversionCountsReport = {
      startDate: "2026-08-27T00:00:00.000Z",
      endDate: "2026-08-29T00:00:00.000Z",
      interval: "day",
      counts: [
        {
          action: "RSVP",
          revenue: {},
          total: 52,
          series: [
            { time: "2026-08-27T07:00:00.000Z", count: 40 },
            { time: "2026-08-28T07:00:00.000Z", count: 12 },
          ],
        },
      ],
    };

    it("issues GET /v1/conversions/counts with no query when called bare", async () => {
      const { context, apiCalls } = fakeContext([json(200, report)], {
        apiKey: "customer-key-1",
      });

      const counts = await new Conversions(context).counts.list();

      expect(counts).toEqual(report);
      expectTypeOf(counts).toEqualTypeOf<ConversionCountsReport>();
      const [call] = apiCalls();
      expect(call?.url).toBe(
        "https://api.example.test/api/v1/conversions/counts",
      );
      expect(call?.init.method).toBe("GET");
      expect(call && headersOf(call).get("x-api-key")).toBe("customer-key-1");
      expect(call?.init.body).toBeUndefined();
    });

    it("sends a single action and ISO string bounds as query keys", async () => {
      const { context, apiCalls } = fakeContext([json(200, report)], {
        apiKey: "customer-key-1",
      });

      await new Conversions(context).counts.list({
        action: "RSVP",
        startDate: "2026-08-27T00:00:00Z",
        endDate: "2026-08-29T00:00:00Z",
        interval: "week",
        productId: "drop_123",
      });

      const [call] = apiCalls();
      expect(call?.url).toBe(
        "https://api.example.test/api/v1/conversions/counts?action=RSVP&startDate=2026-08-27T00%3A00%3A00Z&endDate=2026-08-29T00%3A00%3A00Z&interval=week&productId=drop_123",
      );
    });

    it("repeats the action key for an array and serializes Date bounds as ISO strings", async () => {
      const { context, apiCalls } = fakeContext([json(200, report)], {
        apiKey: "customer-key-1",
      });

      await new Conversions(context).counts.list({
        action: ["PURCHASE", "RSVP"],
        startDate: new Date("2026-08-27T00:00:00.000Z"),
        endDate: new Date("2026-08-29T00:00:00.000Z"),
      });

      const [call] = apiCalls();
      const url = new URL(call?.url ?? "");
      expect(url.searchParams.getAll("action")).toEqual(["PURCHASE", "RSVP"]);
      expect(url.searchParams.get("startDate")).toBe(
        "2026-08-27T00:00:00.000Z",
      );
      expect(url.searchParams.get("endDate")).toBe("2026-08-29T00:00:00.000Z");
    });

    it("rejects an empty action array before any request", async () => {
      const { context, apiCalls } = fakeContext([], {
        apiKey: "customer-key-1",
      });

      const failure: unknown = await new Conversions(context).counts
        .list({ action: [] })
        .catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(LayloConfigurationError);
      expect(apiCalls()).toHaveLength(0);
    });

    it("rejects an invalid Date bound before any request", async () => {
      const { context, apiCalls } = fakeContext([], {
        apiKey: "customer-key-1",
      });

      const failure: unknown = await new Conversions(context).counts
        .list({ startDate: new Date("not a date") })
        .catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(LayloConfigurationError);
      expect((failure as LayloConfigurationError).message).toMatch(/startDate/);
      expect(apiCalls()).toHaveLength(0);
    });

    it("surfaces a 400 for an inverted window as BadRequestError", async () => {
      const { context } = fakeContext(
        [
          json(400, {
            error: {
              code: "BAD_REQUEST",
              message:
                "Invalid date range: 'startDate' must be before 'endDate'",
            },
          }),
        ],
        { apiKey: "customer-key-1" },
      );

      const failure: unknown = await new Conversions(context).counts
        .list({
          startDate: "2026-08-29T00:00:00Z",
          endDate: "2026-08-27T00:00:00Z",
        })
        .catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(BadRequestError);
      expect((failure as BadRequestError).message).toBe(
        "Invalid date range: 'startDate' must be before 'endDate'",
      );
    });

    it("retries a 503 like any other read", async () => {
      vi.useFakeTimers();
      try {
        const { context } = fakeContext([json(503, {}), json(200, report)], {
          apiKey: "customer-key-1",
        });
        const result = new Conversions(context).counts.list();

        await vi.runAllTimersAsync();

        await expect(result).resolves.toEqual(report);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("events.track", () => {
    const trackedBody = {
      status: "success",
      tracked: {
        action: "PURCHASE",
        metadata: { uniqueId: "order_123", currency: "USD", totalPrice: 59.5 },
        name: "VIP ticket",
        timestamp: "2026-08-25T12:30:00.000Z",
        user: { emailMarketingConsent: true, hasEmail: true, hasPhone: false },
      },
    };

    it("POSTs the event and keeps the full status envelope", async () => {
      const { context, apiCalls } = fakeContext([json(200, trackedBody)], {
        apiKey: "customer-key-1",
      });

      const receipt = await new Conversions(context).events.track({
        action: "PURCHASE",
        name: "VIP ticket",
        timestamp: "2026-08-25T12:30:00.000Z",
        metadata: { uniqueId: "order_123", currency: "USD", totalPrice: 59.5 },
        user: { email: "fan@example.invalid", emailMarketingConsent: true },
      });

      expect(receipt).toEqual(trackedBody);
      expectTypeOf(receipt).toEqualTypeOf<TrackConversionResponse>();
      const [call] = apiCalls();
      expect(call?.url).toBe(
        "https://api.example.test/api/v1/conversions/events",
      );
      expect(call?.init.method).toBe("POST");
      expect(bodyOf(call).user).toEqual({
        email: "fan@example.invalid",
        emailMarketingConsent: true,
      });
    });

    it("serializes a Date timestamp as an ISO string", async () => {
      const { context, apiCalls } = fakeContext([json(200, trackedBody)], {
        apiKey: "customer-key-1",
      });

      await new Conversions(context).events.track({
        action: "PURCHASE",
        name: "VIP ticket",
        timestamp: new Date("2026-08-25T12:30:00.000Z"),
        metadata: { uniqueId: "order_123" },
        user: { phone: "+12025550142", smsMarketingConsent: true },
      });

      const [call] = apiCalls();
      expect(bodyOf(call).timestamp).toBe("2026-08-25T12:30:00.000Z");
    });

    it("rejects an invalid Date timestamp before any request", async () => {
      const { context, apiCalls } = fakeContext([], {
        apiKey: "customer-key-1",
      });

      const failure: unknown = await new Conversions(context).events
        .track({
          action: "PURCHASE",
          name: "VIP ticket",
          timestamp: new Date("not a date"),
          metadata: { uniqueId: "order_123" },
          user: { email: "fan@example.invalid" },
        })
        .catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(LayloConfigurationError);
      expect(apiCalls()).toHaveLength(0);
    });

    it("surfaces a 400 as BadRequestError with the server message intact", async () => {
      const { context } = fakeContext(
        [
          json(400, {
            error: { code: "BAD_REQUEST", message: "name must not be empty" },
          }),
        ],
        { apiKey: "customer-key-1" },
      );

      const failure: unknown = await new Conversions(context).events
        .track({
          action: "PURCHASE",
          name: "",
          timestamp: "2026-08-25T12:30:00.000Z",
          metadata: { uniqueId: "order_123" },
          user: { email: "fan@example.invalid" },
        })
        .catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(BadRequestError);
      expect((failure as BadRequestError).message).toBe(
        "name must not be empty",
      );
    });

    it("returns a failure status without throwing", async () => {
      const { context } = fakeContext(
        [json(200, { ...trackedBody, status: "failure" })],
        { apiKey: "customer-key-1" },
      );

      const receipt = await new Conversions(context).events.track({
        action: "PURCHASE",
        name: "VIP ticket",
        timestamp: "2026-08-25T12:30:00.000Z",
        metadata: { uniqueId: "order_123" },
        user: { email: "fan@example.invalid" },
      });

      expect(receipt.status).toBe("failure");
    });
  });
});
