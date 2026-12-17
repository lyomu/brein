import Config

config :chat, ChatWeb.Endpoint,
  adapter: Bandit.PhoenixAdapter,
  pubsub_server: Chat.PubSub,
  render_errors: [formats: [json: ChatWeb.ErrorJSON], layout: false]

config :logger, :default_formatter, format: "$time $metadata[$level] $message\n"
config :phoenix, :json_library, Jason

import_config "#{config_env()}.exs"
