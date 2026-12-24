defmodule ChatWeb.MemberSocket do
  use Phoenix.Socket

  channel("tenant:*", ChatWeb.TenantChannel)
  channel("page:*", ChatWeb.PageChannel)
  channel("room:*", ChatWeb.RoomChannel)

  @impl true
  def connect(%{"token" => token}, socket, _connect_info) do
    case Chat.Token.verify(token, Application.fetch_env!(:chat, :token_secret)) do
      {:ok, %{"sub" => member, "tenant" => tenant, "slug" => slug} = claims} ->
        if Chat.ClosedTenants.closed?(tenant),
          do: :error,
          else: {:ok, assign(socket, member_id: member, tenant_id: tenant, slug: slug, name: claims["name"] || "")}

      :error ->
        :error
    end
  end

  def connect(_params, _socket, _connect_info), do: :error

  @impl true
  def id(socket), do: "member:" <> socket.assigns.member_id
end
