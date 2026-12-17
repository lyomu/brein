import Config

config :chat, ChatWeb.Endpoint,
  http: [ip: {127, 0, 0, 1}, port: 4002],
  secret_key_base: String.duplicate("t", 64),
  server: false

config :chat,
  token_secret: "fixture-secret-0123456789abcdef0123456789",
  base_domain: "localhost",
  redis_url: nil

config :logger, level: :warning
