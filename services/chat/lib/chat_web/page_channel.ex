defmodule ChatWeb.PageChannel do
  @moduledoc """
  One channel per open wiki page: who else has it open, their cursors (Yjs awareness, relayed
  as opaque bytes), and the page's edits as the API stores them. Joining needs a page token
  from the API, which issues one only to people who may open the page. Edits never come in
  here: they go to the API, which checks edit rights, numbers them and sends them back out.
  """
  use Phoenix.Channel
  use ChatWeb.TenantGuard
  alias Chat.Presence

  # A cursor or selection update is small; anything larger is not awareness.
  @max_awareness 16_384

  @impl true
  def join("page:" <> page, %{"token" => token}, socket) do
    with {:ok, claims} <- Chat.Token.verify_page(token, Application.fetch_env!(:chat, :token_secret)),
         true <- claims["page"] == page,
         true <- claims["tenant"] == socket.assigns.tenant_id,
         true <- claims["sub"] == socket.assigns.member_id,
         true <- ChatWeb.TenantGuard.open?(socket) do
      send(self(), :after_join)
      {:ok, assign(socket, page_id: page, can_edit: claims["edit"])}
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
        editing: socket.assigns.can_edit,
        online_at: System.system_time(:second)
      })

    push(socket, "presence_state", Presence.list(socket))
    {:noreply, socket}
  end

  @impl true
  def handle_in("awareness", %{"update" => update}, socket)
      when is_binary(update) and byte_size(update) <= @max_awareness do
    broadcast_from!(socket, "awareness", %{"update" => update, "from" => socket.assigns.member_id})
    {:noreply, socket}
  end

  def handle_in(_event, _payload, socket), do: {:reply, {:error, %{reason: "unknown"}}, socket}
end
