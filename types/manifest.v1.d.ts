// Generated from schema/manifest.v1.schema.json by npm run types. Do not edit.

export type LlmConnection = Connection & {
  protocol: "openai_chat" | "openai_responses" | "anthropic_messages" | "google_generate_content" | "on_device";
  [k: string]: unknown;
};
export type SttConnection = Connection & {
  protocol: "openai_transcriptions" | "deepgram" | "native" | "on_device";
  recorded_limits?: {
    max_bytes: number | null;
    max_duration_s: number;
    [k: string]: unknown;
  } | null;
  [k: string]: unknown;
};
export type Price =
  | {
      unit: "usd_per_mtok";
      route: string;
      input: number;
      output: number;
      audio_input?: number | null;
      cache_read?: number | null;
      [k: string]: unknown;
    }
  | {
      unit: "usd_per_hour" | "usd_per_minute";
      route: string;
      amount: number;
      until?: string | null;
      [k: string]: unknown;
    };

/**
 * Shared LLM and speech-to-text provider and model catalog for Char and Anarlog, schema major 1. Consumers ignore unknown fields; a breaking change publishes a new major path.
 */
export interface ModelCatalogManifest {
  schema_version: 1;
  generated_at: string;
  sources: Source[];
  providers: Provider[];
  models: Model[];
  /**
   * Per-app defaults, keyed by app.
   */
  defaults: {
    anarlog: AppDefaults;
    char: AppDefaults;
    [k: string]: AppDefaults;
  };
  [k: string]: unknown;
}
export interface Source {
  id: string;
  url: string;
  fetched_at: string | null;
  [k: string]: unknown;
}
export interface Provider {
  /**
   * App provider id, e.g. `google_generative_ai`. Stable; saved settings refer to it.
   */
  id: string;
  label: string;
  /**
   * @minItems 1
   */
  kinds: ["llm" | "stt", ...("llm" | "stt")[]];
  /**
   * What the user supplies. Wire auth (header names, schemes) stays in app code.
   */
  credential: "api_key" | "api_key_optional" | "access_token" | "oauth" | "none";
  oauth_flow?: ("pkce_paste" | "pkce_loopback" | "device_code") | null;
  /**
   * Connected through a consumer subscription rather than a developer API key.
   */
  subscription: boolean;
  subscription_twin?: string | null;
  /**
   * Built into the app (account-backed or on device), so the user configures nothing.
   */
  built_in: boolean;
  local: ("on_device" | "loopback") | null;
  docs_url?: string | null;
  key_url?: string | null;
  /**
   * Every hostname the app contacts for this provider by default, for network allowlists. Empty when the user supplies the host.
   */
  hosts: string[];
  llm?: LlmConnection;
  stt?: SttConnection;
  [k: string]: unknown;
}
export interface Connection {
  base_url: string | null;
  /**
   * The user must enter a base URL.
   */
  base_url_required: boolean;
  base_url_template?: string | null;
  models_endpoint: string | null;
  /**
   * Where the model picker gets its ids: this catalog, the provider's live listing, or typed by the user.
   */
  model_source: "catalog" | "live" | "user";
  regions?: {
    id: string;
    residency: string;
    base_url: string;
    [k: string]: unknown;
  }[];
  [k: string]: unknown;
}
export interface Model {
  /**
   * Canonical id, OpenRouter style `<vendor>/<model>`; `~` prefixes a moving alias. Stable: a rename is a new id plus `deprecated.replaced_by`.
   */
  id: string;
  kind: "llm" | "stt";
  /**
   * Model maker, as OpenRouter's id prefix.
   */
  vendor: string;
  label: string;
  /**
   * Native id per route: `openrouter`, `vercel`, or an app provider id such as `groq`. Null means the route does not serve it.
   */
  route_ids: {
    [k: string]: string | null;
  };
  /**
   * Per route: true when the route offers a zero-data-retention endpoint for this model.
   */
  zdr: {
    [k: string]: boolean;
  };
  /**
   * Per route: the reasoning efforts that route accepts for this model, an empty list when it accepts none. A route without an entry falls back to `efforts`.
   */
  route_efforts: {
    [k: string]: string[];
  };
  status: "preview" | "ga";
  tier?: ("frontier" | "standard" | "fast") | null;
  capabilities?: ("chat" | "vision" | "audio" | "tools" | "json_schema")[];
  efforts?: string[] | null;
  context_tokens?: number | null;
  max_output_tokens?: number | null;
  resolves?: {
    global: string | null;
    eu: string | null;
    [k: string]: unknown;
  } | null;
  stt?: SttModel | null;
  price?: Price | null;
  listed: {
    anarlog: boolean;
    char: boolean;
    [k: string]: boolean;
  };
  source_url?: string | null;
  deprecated: {
    replaced_by: string | null;
    since: string | null;
    removal_date: string | null;
    [k: string]: unknown;
  } | null;
  /**
   * Set when the model left every upstream source; ids are never deleted. A retired model is listed for no app and is no app's default. Separate from `deprecated`, which means still served with a replacement.
   */
  retired: {
    since: string;
    [k: string]: unknown;
  } | null;
  [k: string]: unknown;
}
export interface SttModel {
  /**
   * Per route: the wire id for each mode, null when the mode is not offered there.
   */
  mode_ids: {
    [k: string]: {
      live: string | null;
      recorded: string | null;
      [k: string]: unknown;
    };
  };
  /**
   * ISO 639-1 codes per mode. Null until curated, or when the provider publishes no list.
   */
  languages: {
    live: string[] | null;
    recorded: string[] | null;
    [k: string]: unknown;
  } | null;
  multilingual: boolean | null;
  diarization: boolean | null;
  [k: string]: unknown;
}
export interface AppDefaults {
  llm: ModelRef | null;
  stt_live: ModelRef | null;
  stt_recorded: ModelRef | null;
  stt_fallback?: ModelRef | null;
  /**
   * Per-provider defaults: the native id preselected when the user picks that provider.
   */
  providers?: {
    [k: string]: {
      llm?: string | null;
      stt?: string | null;
    };
  };
  [k: string]: unknown;
}
export interface ModelRef {
  provider: string;
  /**
   * Native id on that provider's route.
   */
  model: string;
  [k: string]: unknown;
}
