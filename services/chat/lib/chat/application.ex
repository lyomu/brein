defmodule Chat.Application do
  @moduledoc """
  Company Brain's realtime gateway. It holds sockets only: every write goes through the API,
  and the API's events arrive over Redis (channel "cb:events") to be relayed to each tenant.
  """
  use Application

  @impl true
  def start(_type, _args) do
    Chat.ClosedTenants.init()
    redis = Application.get_env(:chat, :redis_url)

    children =
      [{Phoenix.PubSub, name: Chat.PubSub}, Chat.Presence] ++
        if(redis, do: [{Chat.RedisBridge, redis}], else: []) ++
        [ChatWeb.Endpoint]

    Supervisor.start_link(children, strategy: :one_for_one, name: Chat.Supervisor)
  end
end
