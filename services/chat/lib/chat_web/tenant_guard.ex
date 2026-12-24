defmodule ChatWeb.TenantGuard do
  @moduledoc "Refuses to join, and ends, any channel of a workspace that is suspended."
  alias Chat.ClosedTenants

  defmacro __using__(_opts) do
    quote do
      @impl true
      def handle_info(:tenant_closed, socket), do: ChatWeb.TenantGuard.stop(socket)
    end
  end

  @doc "Call first in join/3. Listens before looking, so a suspension in between isn't missed."
  def open?(socket) do
    tenant = socket.assigns.tenant_id
    :ok = Phoenix.PubSub.subscribe(Chat.PubSub, ClosedTenants.topic(tenant))
    not ClosedTenants.closed?(tenant)
  end

  def stop(socket) do
    ChatWeb.Endpoint.local_broadcast("member:" <> socket.assigns.member_id, "disconnect", %{})
    {:stop, {:shutdown, :closed}, socket}
  end
end
