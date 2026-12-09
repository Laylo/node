import { TokenProvider } from "./core/auth.js";
import {
  assertCustomerAllowed,
  customerFrom,
  type Customer,
} from "./core/customer.js";
import { LayloConfigurationError } from "./core/errors.js";
import { HttpClient } from "./core/http.js";
import { DEFAULT_MAX_RETRIES } from "./core/retry.js";
import { Auth } from "./resources/auth.js";
import type { ResourceContext } from "./resources/base.js";
import { Billing } from "./resources/billing.js";
import { Conversions } from "./resources/conversions.js";
import { Customers } from "./resources/customers.js";
import { Drops } from "./resources/drops.js";
import { Fans } from "./resources/fans.js";
import { Keys } from "./resources/keys.js";
import { Messages } from "./resources/messages.js";
import { VERSION } from "./version.js";

/** Base URL used when `baseUrl` is not given. */
export const DEFAULT_BASE_URL = "https://events.laylo.com/api";

/** Per-request timeout in milliseconds used when `timeoutMs` is not given. */
export const DEFAULT_TIMEOUT_MS = 30_000;

export { DEFAULT_MAX_RETRIES } from "./core/retry.js";

const AUTH_DOCS = "https://developers.laylo.com/authentication";

/**
 * Settings for the Laylo client. Authenticate one of two ways: with integrator
 * credentials (`userId`, `accessKey`, and `secretKey`), to act on behalf of
 * many customers, or with a customer `apiKey` on its own, to act as that one
 * account. An API-key-only client sends no access token, is limited to 20
 * requests a minute per account by default (Laylo can raise the limit on a
 * specific key, which then gets its own budget), cannot name customers by `creatorId`, and
 * cannot call `customers.list()` or `auth.createToken()`. Its calls are also
 * bound by the key's own permissions. Keys can't be granted "write" yet, so
 * for now these clients are read-only and writes such as `fans.subscribe`
 * get a `PermissionError`.
 */
export interface ClientOptions {
  /**
   * Laylo user id of the account your integrator credentials were issued
   * under; defaults to `process.env.LAYLO_USER_ID`. Leave it, `accessKey`, and
   * `secretKey` all unset to authenticate with `apiKey` alone. Passing any of
   * the three with a value, even `""`, turns their environment variables off
   * for all three, so `userId: ""` authenticates with `apiKey` alone despite a
   * stray `LAYLO_USER_ID`. Passing one as `undefined` falls back to its
   * environment variable and counts as asking for integrator credentials, so
   * the client throws rather than using `apiKey` alone when none is found.
   */
  userId?: string | undefined;
  /**
   * Integrator access key; defaults to `process.env.LAYLO_ACCESS_KEY`.
   */
  accessKey?: string | undefined;
  /**
   * Integrator secret key; defaults to `process.env.LAYLO_SECRET_KEY`.
   */
  secretKey?: string | undefined;
  /**
   * Customer API key used by calls that do not name their own customer;
   * defaults to `process.env.LAYLO_API_KEY`. With integrator credentials,
   * leave it and `creatorId` unset when one process serves several customers
   * and scope each with `forCustomer`. Without them, this key alone
   * authenticates the client as its account and is required; to act for
   * several accounts that way, construct with one account's key and scope to
   * the others with `forCustomer(apiKey)`, which shares the connections. Each
   * call except `keys.verify()` needs the key to carry the "read" or "write"
   * permission it requires (a key with none stored can only read, and an
   * empty list allows nothing); a missing one throws `PermissionError`. Keys
   * can't be granted "write" yet, so writes aren't available this way for now.
   */
  apiKey?: string | undefined;
  /**
   * Laylo user id of an account on your roster, used in place of an API key by
   * calls that do not name their own customer; defaults to
   * `process.env.LAYLO_CREATOR_ID`. Only accounts that sit under your
   * integration's own Laylo account can be named this way, and only with
   * integrator credentials. Set either this or `apiKey`, not both.
   */
  creatorId?: string | undefined;
  /**
   * Identifies your integration in the `X-Laylo-Source` header; no default.
   */
  source?: string | undefined;
  /** Origin and path prefix for every request; defaults to `DEFAULT_BASE_URL`. */
  baseUrl?: string | undefined;
  /**
   * Per-request timeout in milliseconds, a positive integer; defaults to
   * `DEFAULT_TIMEOUT_MS`.
   */
  timeoutMs?: number | undefined;
  /**
   * Retries after the first attempt, a non-negative integer where `0` disables
   * retrying; defaults to `DEFAULT_MAX_RETRIES`.
   */
  maxRetries?: number | undefined;
  /**
   * `fetch` implementation to call the API with; defaults to the global one.
   * Supply your own to route requests through a proxy or a custom agent.
   */
  fetch?: typeof globalThis.fetch | undefined;
}

// Unexported so forCustomer views can share the parent's transport and token
// cache without widening the public `ClientOptions`.
const SHARED = Symbol("laylo.node.shared");

interface SharedCore {
  http: HttpClient;
  tokens: TokenProvider | undefined;
  userId: string | undefined;
  accessKey: string | undefined;
  baseUrl: string;
}

type ClientInit = ClientOptions & { [SHARED]?: SharedCore };

type CredentialOption = "userId" | "accessKey" | "secretKey";

const missingCredential = (
  option: CredentialOption,
  env: string,
  cause: string,
) =>
  new LayloConfigurationError(
    `${option} is missing — pass it when constructing the client or set ${env}. ${cause} See ${AUTH_DOCS}`,
  );

const required = (
  value: string | undefined,
  option: CredentialOption,
  env: string,
  cause: string,
): string => {
  if (typeof value !== "string" || value.length === 0) {
    throw missingCredential(option, env, cause);
  }
  return value;
};

const validBaseUrl = (baseUrl: string): string => {
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new LayloConfigurationError(
      `baseUrl must be an absolute http(s) URL, received ${JSON.stringify(baseUrl)}`,
    );
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new LayloConfigurationError(
      `baseUrl must use http or https, received ${JSON.stringify(baseUrl)}`,
    );
  }
  if (parsed.search !== "" || parsed.hash !== "") {
    throw new LayloConfigurationError(
      `baseUrl must not carry a query string or fragment, received ${JSON.stringify(baseUrl)}`,
    );
  }
  return baseUrl;
};

const wholeNumber = (
  value: number,
  option: "timeoutMs" | "maxRetries",
  min: 0 | 1,
): number => {
  if (!Number.isInteger(value) || value < min) {
    throw new LayloConfigurationError(
      `${option} must be ${min === 1 ? "a positive" : "a non-negative"} integer, received ${String(value)}`,
    );
  }
  return value;
};

// An empty LAYLO_API_KEY= line in a .env means "not set", not "the empty key".
const envOrUnset = (name: string): string | undefined => {
  const value = process.env[name];
  return value === undefined || value === "" ? undefined : value;
};

const INTEGRATOR_CREDENTIALS = [
  ["userId", "LAYLO_USER_ID"],
  ["accessKey", "LAYLO_ACCESS_KEY"],
  ["secretKey", "LAYLO_SECRET_KEY"],
] as const;

interface IntegratorCredentials {
  userId: string;
  accessKey: string;
  secretKey: string;
}

// A deploy that loses all three must fail here, not quietly become a key-only
// client; passing one as undefined marks the caller as expecting them.
const integratorFromOptionsOrEnv = (
  options: ClientOptions,
): IntegratorCredentials | undefined => {
  const inCode = INTEGRATOR_CREDENTIALS.some(
    ([option]) => options[option] !== undefined,
  );
  const [userId, accessKey, secretKey] = INTEGRATOR_CREDENTIALS.map(
    ([option, env]) => {
      const value = inCode ? options[option] : envOrUnset(env);
      return value === "" ? undefined : value;
    },
  );
  const values = { userId, accessKey, secretKey };
  const supplied = INTEGRATOR_CREDENTIALS.filter(
    ([option]) => values[option] !== undefined,
  );
  if (supplied.length === 0) {
    const expected = INTEGRATOR_CREDENTIALS.find(([option]) =>
      Object.hasOwn(options, option),
    );
    if (inCode || expected === undefined) {
      return undefined;
    }
    throw missingCredential(
      expected[0],
      expected[1],
      `It was passed as undefined, so integrator credentials are expected; leave all three out, or pass them as "", to authenticate with the API key alone.`,
    );
  }
  const sources = supplied.map(([option, env]) => (inCode ? option : env));
  const unset = inCode
    ? `pass ${sources.length === 1 ? "it" : "them"} as "" or leave ${sources.length === 1 ? "it" : "them"} out`
    : `unset ${sources.length === 1 ? "it" : "them"}, or pass userId: "",`;
  const cause = `${sources.join(" and ")} ${sources.length === 1 ? "is" : "are"} set, so all three integrator credentials are needed; ${unset} to authenticate with the API key alone.`;
  return {
    userId: required(userId, "userId", "LAYLO_USER_ID", cause),
    accessKey: required(accessKey, "accessKey", "LAYLO_ACCESS_KEY", cause),
    secretKey: required(secretKey, "secretKey", "LAYLO_SECRET_KEY", cause),
  };
};

const noCredentials = () =>
  new LayloConfigurationError(
    `No credentials found — pass userId, accessKey, and secretKey (or set LAYLO_USER_ID, LAYLO_ACCESS_KEY, and LAYLO_SECRET_KEY) to act for your customers as an integrator, or pass only a customer apiKey (or set LAYLO_API_KEY) to act as that one account. See ${AUTH_DOCS}`,
  );

// Naming either half of the customer in code turns the environment off for
// both, so an explicit creatorId is not refused for clashing with a
// LAYLO_API_KEY that happens to be set.
const customerFromOptionsOrEnv = (
  options: ClientOptions,
): Customer | undefined => {
  if (options.apiKey !== undefined || options.creatorId !== undefined) {
    return customerFrom(options);
  }
  const apiKey = envOrUnset("LAYLO_API_KEY");
  const creatorId = envOrUnset("LAYLO_CREATOR_ID");
  if (apiKey !== undefined && creatorId !== undefined) {
    throw new LayloConfigurationError(
      "Set either LAYLO_API_KEY or LAYLO_CREATOR_ID to name the customer, not both",
    );
  }
  return customerFrom({ apiKey, creatorId });
};

// Enough of the key to tell two apart in a log without disclosing either.
const mask = (apiKey: string | undefined) => {
  if (apiKey === undefined) {
    return undefined;
  }
  return apiKey.length < 8 ? "[redacted]" : `…${apiKey.slice(-4)}`;
};

/**
 * The Laylo API client. Construct it once with your integrator credentials and
 * reach every endpoint through its resources; access tokens are minted and
 * refreshed for you. An account calling its own data can instead construct
 * it with only that account's API key, which is sent on every request in
 * place of an access token and is limited to 20 requests a minute by default;
 * Laylo can raise the limit on a specific key, which then gets its own budget.
 * @example
 * ```ts
 * const laylo = new Laylo({
 *   userId: process.env.LAYLO_USER_ID,
 *   accessKey: process.env.LAYLO_ACCESS_KEY,
 *   secretKey: process.env.LAYLO_SECRET_KEY,
 * });
 *
 * const customer = laylo.forCustomer(customerApiKey);
 * await customer.keys.verify();
 *
 * // Or, for an account on your own roster, name it by id instead of a key:
 * const rosterAccount = laylo.forCustomer({ creatorId: customerUserId });
 * await rosterAccount.drops.list();
 *
 * // Or, for your own account alone, with just its API key:
 * const own = new Laylo({ apiKey: process.env.LAYLO_API_KEY });
 * await own.drops.list();
 * ```
 * @see https://developers.laylo.com
 */
export class Laylo {
  /** The resolved base URL every request is sent to. */
  readonly baseUrl: string;

  private readonly core: SharedCore;
  private readonly customer: Customer | undefined;
  private keysResource: Keys | undefined;
  private dropsResource: Drops | undefined;
  private customersResource: Customers | undefined;
  private conversionsResource: Conversions | undefined;
  private fansResource: Fans | undefined;
  private messagesResource: Messages | undefined;
  private billingResource: Billing | undefined;
  private authResource: Auth | undefined;

  /**
   * @param options Credentials and transport settings; each falls back to its
   * environment variable where it has one.
   */
  constructor(options: ClientOptions = {}) {
    const shared = (options as ClientInit)[SHARED];
    if (shared !== undefined) {
      this.core = shared;
      this.baseUrl = shared.baseUrl;
      this.customer = customerFrom(options);
      if (this.customer === undefined) {
        throw new LayloConfigurationError(
          "forCustomer needs an apiKey or a creatorId",
        );
      }
      assertCustomerAllowed(this.customer, shared.tokens !== undefined);
      return;
    }

    const integrator = integratorFromOptionsOrEnv(options);
    const customer = customerFromOptionsOrEnv(options);
    if (integrator === undefined && customer === undefined) {
      throw noCredentials();
    }
    assertCustomerAllowed(customer, integrator !== undefined);
    const baseUrl = validBaseUrl(options.baseUrl ?? DEFAULT_BASE_URL);
    const timeoutMs = wholeNumber(
      options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      "timeoutMs",
      1,
    );
    const maxRetries = wholeNumber(
      options.maxRetries ?? DEFAULT_MAX_RETRIES,
      "maxRetries",
      0,
    );

    const http = new HttpClient({
      baseUrl,
      timeoutMs,
      maxRetries,
      userAgent: `laylo-node/${VERSION}`,
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
      ...(options.source === undefined ? {} : { source: options.source }),
    });

    this.core = {
      http,
      tokens:
        integrator === undefined
          ? undefined
          : new TokenProvider({ ...integrator, http }),
      userId: integrator?.userId,
      accessKey: integrator?.accessKey,
      baseUrl,
    };
    this.baseUrl = baseUrl;
    this.customer = customer;
  }

  /**
   * Scopes a client to one customer, for a process acting on behalf of several
   * Laylo accounts. Name the customer by the API key they gave you, or, when
   * their account sits under your integration's own Laylo account, by their
   * user id. The view shares this client's connections and access token, so
   * making one per request is cheap. A client constructed with only an API
   * key can scope to another API key but not to a `creatorId`.
   * @param customer The customer's API key, or `{ apiKey }` or `{ creatorId }`.
   * @returns A client whose calls act as that customer unless a call names its
   * own.
   * @example
   * ```ts
   * const drops = await laylo.forCustomer(customerApiKey).drops.list();
   * const rosterDrops = await laylo
   *   .forCustomer({ creatorId: customerUserId })
   *   .drops.list();
   * ```
   */
  forCustomer(customer: string | Customer): Laylo {
    const fields =
      typeof customer === "string" ? { apiKey: customer } : customer;
    return new Laylo({ ...fields, [SHARED]: this.core } as ClientInit);
  }

  /**
   * @returns Customer API key checks: `laylo.keys.verify()`.
   */
  get keys(): Keys {
    return (this.keysResource ??= new Keys(this.context()));
  }

  /**
   * @returns Drop reads: `laylo.drops.list()`.
   */
  get drops(): Drops {
    return (this.dropsResource ??= new Drops(this.context()));
  }

  /**
   * @returns The roster of accounts under your own: `laylo.customers.list()`.
   * Needs integrator credentials.
   */
  get customers(): Customers {
    return (this.customersResource ??= new Customers(this.context()));
  }

  /**
   * @returns Conversion definitions, counts, and event tracking.
   */
  get conversions(): Conversions {
    return (this.conversionsResource ??= new Conversions(this.context()));
  }

  /**
   * @returns Fan subscription checks, subscribing, and segment counts.
   */
  get fans(): Fans {
    return (this.fansResource ??= new Fans(this.context()));
  }

  /**
   * @returns The customer's sent and scheduled messages,
   * `laylo.messages.list()`, SMS sends to subscribed fans,
   * `laylo.messages.sms.send()`, and messages to a fan segment,
   * `laylo.messages.segments.send()` and `.schedule()`.
   */
  get messages(): Messages {
    return (this.messagesResource ??= new Messages(this.context()));
  }

  /**
   * @returns Message credit usage: `laylo.billing.creditUsage.get()` and
   * `.getForProducts()`.
   */
  get billing(): Billing {
    return (this.billingResource ??= new Billing(this.context()));
  }

  /**
   * @returns Access tokens, for calling the API outside the SDK. Needs
   * integrator credentials.
   */
  get auth(): Auth {
    return (this.authResource ??= new Auth(this.core.tokens));
  }

  private context(): ResourceContext {
    return {
      http: this.core.http,
      tokens: this.core.tokens,
      customer: this.customer,
    };
  }

  /**
   * @returns The user id, access key, base URL, creator id, and a masked API
   * key — `private` fields are enumerable at runtime, so without this a
   * structured logger serializing the client would emit the customer key and
   * the secret key. The user id, access key, and creator id identify accounts
   * but do not authenticate on their own, so they are shown in full. The user
   * id, access key, and secret key are `undefined` on a client constructed
   * with only an API key.
   */
  toJSON(): {
    mode: "integrator" | "apiKey";
    userId: string | undefined;
    accessKey: string | undefined;
    baseUrl: string;
    apiKey: string | undefined;
    creatorId: string | undefined;
    secretKey: "[redacted]" | undefined;
  } {
    return {
      mode: this.core.tokens === undefined ? "apiKey" : "integrator",
      userId: this.core.userId,
      accessKey: this.core.accessKey,
      baseUrl: this.baseUrl,
      apiKey: mask(this.customer?.apiKey),
      creatorId: this.customer?.creatorId,
      secretKey: this.core.tokens === undefined ? undefined : "[redacted]",
    };
  }

  /**
   * @returns A description with the secret redacted and the customer key
   * masked, so the client is safe to `console.log` or `util.inspect`.
   */
  [Symbol.for("nodejs.util.inspect.custom")](): string {
    const { mode, userId, accessKey, apiKey, creatorId, secretKey } =
      this.toJSON();
    const show = (value: string | undefined) =>
      value === undefined ? "undefined" : JSON.stringify(value);
    return `Laylo { mode: ${JSON.stringify(mode)}, userId: ${show(userId)}, accessKey: ${show(accessKey)}, baseUrl: ${JSON.stringify(this.baseUrl)}, apiKey: ${show(apiKey)}, creatorId: ${show(creatorId)}, secretKey: ${secretKey ?? "undefined"} }`;
  }
}
