defmodule ChatWeb.RoomChannel do
  @moduledoc """
  One channel per open chat conversation: who has it open and who is typing. Joining needs a
  room token from the API, which issues one only to people who may open the conversation.
  Messages never travel here: they go to the API, which checks access, stores them and sends a
  nudge (ids only) over the tenant channel. A missed typing signal costs nothing.
  """
  use Phoenix.Channel
  use ChatWeb.TenantGuard
  alias Chat.Presence

  @impl true
  def join("room:" <> room, %{"token" => token}, socket) do
    with {:ok, claims} <- Chat.Token.verify_room(token, Application.fetch_env!(:chat, :token_secret)),
         true <- claims["room"] == room,
         true <- claims["tenant"] == socket.assigns.tenant_id,
         true <- claims["sub"] == socket.assigns.member_id,
         true <- ChatWeb.TenantGuard.open?(socket) do
      send(self(), :after_join)
      {:ok, assign(socket, room_id: room)}
    else
      _ -> {:error, %{reason: "forbidden"}}
    end
  end

  def join(_topic, _params, _socket), do: {:error, %{reason: "forbidden"}}

  @impl true
  def handle_info(:after_join, socket) do
    {:ok, _} =
      Presence.track(socket, socket.assigns.member_id, %{
        name: socket.assigns.name,
        online_at: System.system_time(:second)
      })

    push(socket, "presence_state", Presence.list(socket))
    {:noreply, socket}
  end

  @impl true
  def handle_in("typing", _payload, socket) do
    broadcast_from!(socket, "typing", %{"member" => socket.assigns.member_id, "name" => socket.assigns.name})
    {:noreply, socket}
  end

  def handle_in(_event, _payload, socket), do: {:reply, {:error, %{reason: "unknown"}}, socket}
end
