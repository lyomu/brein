import Config

# Everything comes from the environment (see infra/compose/.env.example).
if config_env() != :test do
  required = fn name -> System.get_env(name) || raise "Environment variable #{name} is missing" end

  secret = fn name ->
    value = required.(name)
    if byte_size(value) < 32, do: raise("#{name} must be at least 32 characters")
    value
  end

  config :chat, ChatWeb.Endpoint,
    http: [ip: {0, 0, 0, 0}, port: String.to_integer(System.get_env("PORT", "4000"))],
    secret_key_base: secret.("SECRET_KEY_BASE"),
    server: true

  config :chat,
    # Same value as the API's CHAT_TOKEN_SECRET.
    token_secret: secret.("CHAT_TOKEN_SECRET"),
    # Sockets are only accepted from <tenant>.<BASE_DOMAIN> pages.
    base_domain: System.get_env("BASE_DOMAIN", "localhost"),
    redis_url: required.("REDIS_URL")
end
