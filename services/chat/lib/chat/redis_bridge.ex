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

  # Wiki edits carry page content, so they go only to the page's channel, whose members the API
  # vetted when it issued their page token. Never to the whole tenant.
  @page_only ~w(wiki.update)

  @doc false
  def relay(%{"type" => type, "payload" => %{"pageId" => page} = payload})
      when type in @page_only and is_binary(page) do
    ChatWeb.Endpoint.broadcast("page:" <> page, "update", Map.delete(payload, "pageId"))
  end

  def relay(%{"type" => type}) when type in @page_only, do: :ok

  # Suspended: end every connection of that workspace now. Nobody is left to tell.
  def relay(%{"type" => "tenant.suspended", "tenantId" => tenant}), do: Chat.ClosedTenants.close(tenant)

  def relay(%{"tenantId" => tenant} = event) do
    if event["type"] == "tenant.reactivated", do: Chat.ClosedTenants.reopen(tenant)
    message = Map.take(event, ["id", "type", "occurredAt", "payload"])
    ChatWeb.Endpoint.broadcast("tenant:" <> tenant, "event", message)

    # Page changes (renamed, moved, deleted) also reach whoever has that page open.
    case event do
      %{"type" => "wiki." <> _, "payload" => %{"pageId" => page}} when is_binary(page) ->
        ChatWeb.Endpoint.broadcast("page:" <> page, "event", message)

      _ ->
        :ok
    end
  end
end
