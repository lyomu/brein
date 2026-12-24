defmodule ChatWeb.TenantChannel do
  @moduledoc """
  One channel per tenant: presence (who's online) and the tenant's events. A member can only
  join their own tenant's topic.
  """
  use Phoenix.Channel
  use ChatWeb.TenantGuard
  alias Chat.Presence

  @impl true
  def join("tenant:" <> tenant, _params, socket) do
    if tenant == socket.assigns.tenant_id and ChatWeb.TenantGuard.open?(socket) do
      send(self(), :after_join)
      {:ok, socket}
    else
      {:error, %{reason: "forbidden"}}
    end
  end

  @impl true
  def handle_info(:after_join, socket) do
    {:ok, _} =
      Presence.track(socket, socket.assigns.member_id, %{
        name: socket.assigns.name,
        status: "online",
        online_at: System.system_time(:second)
      })

    push(socket, "presence_state", Presence.list(socket))
    {:noreply, socket}
  end

  # online | away | busy, chosen by the person; offline is simply not being here.
  @impl true
  def handle_in("status", %{"status" => status}, socket) when status in ~w(online away busy) do
    Presence.update(socket, socket.assigns.member_id, fn meta -> Map.put(meta, :status, status) end)
    {:reply, :ok, socket}
  end

  def handle_in(_event, _payload, socket), do: {:reply, {:error, %{reason: "unknown"}}, socket}
end
