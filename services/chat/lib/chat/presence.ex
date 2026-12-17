defmodule Chat.Presence do
  @moduledoc "Who is online in each tenant, keyed by membership id."
  use Phoenix.Presence, otp_app: :chat, pubsub_server: Chat.PubSub
end
