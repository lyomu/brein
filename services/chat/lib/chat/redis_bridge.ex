defmodule Chat.RedisBridge do
  @moduledoc """
  Subscribes to the API's "cb:events" channel and relays each event to the members of its
  tenant. Delivery is a nudge: clients reload from the API after reconnecting, so a missed
  event is never lost data.
  """
  use GenServer
  require Logger

  @channel "cb:events"

  def start_link(url), do: GenServer.start_link(__MODULE__, url, name: __MODULE__)

  @impl true
  def init(url) do
    {:ok, pubsub} = Redix.PubSub.start_link(url, name: :chat_redis_pubsub)
    {:ok, _ref} = Redix.PubSub.subscribe(pubsub, @channel, self())
    {:ok, %{pubsub: pubsub}}
  end

  @impl true
  def handle_info({:redix_pubsub, _pid, _ref, :message, %{payload: payload}}, state) do
    case Jason.decode(payload) do
      {:ok, %{"tenantId" => tenant} = event} when is_binary(tenant) -> relay(event)
      _ -> Logger.warning("event ignored: no tenant")
    end

    {:noreply, state}
  end

  def handle_info({:redix_pubsub, _pid, _ref, kind, _meta}, state) do
    Logger.info("cb:events subscription: #{kind}")
    {:noreply, state}
  end

  @doc false
  def relay(%{"tenantId" => tenant} = event) do
    ChatWeb.Endpoint.broadcast(
      "tenant:" <> tenant,
      "event",
      Map.take(event, ["id", "type", "occurredAt", "payload"])
    )
  end
end
