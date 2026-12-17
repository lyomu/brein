defmodule ChatWeb.SocketTest do
  use ExUnit.Case, async: false
  import Phoenix.ChannelTest

  @endpoint ChatWeb.Endpoint
  @secret "fixture-secret-0123456789abcdef0123456789"

  defp token(tenant), do: Chat.Token.sign(%{"sub" => "m-1", "tenant" => tenant, "slug" => "acme", "name" => "Leo"}, @secret)

  test "a member joins their own tenant and sees themselves online" do
    {:ok, socket} = connect(ChatWeb.MemberSocket, %{"token" => token("t-1")})
    {:ok, _, _socket} = subscribe_and_join(socket, "tenant:t-1", %{})
    assert_push("presence_state", %{"m-1" => _})
  end

  test "a member can't join another tenant" do
    {:ok, socket} = connect(ChatWeb.MemberSocket, %{"token" => token("t-1")})
    assert {:error, %{reason: "forbidden"}} = subscribe_and_join(socket, "tenant:t-2", %{})
  end

  test "no token, no socket" do
    assert :error = connect(ChatWeb.MemberSocket, %{})
    assert :error = connect(ChatWeb.MemberSocket, %{"token" => "forged"})
  end

  test "events reach only their tenant" do
    {:ok, socket} = connect(ChatWeb.MemberSocket, %{"token" => token("t-1")})
    {:ok, _, _} = subscribe_and_join(socket, "tenant:t-1", %{})
    Chat.RedisBridge.relay(%{"tenantId" => "t-2", "type" => "x", "payload" => %{}})
    refute_push("event", _, 100)
    Chat.RedisBridge.relay(%{"tenantId" => "t-1", "type" => "department.created", "payload" => %{"name" => "Ops"}})
    assert_push("event", %{"type" => "department.created"})
  end

  test "only workspace pages may open sockets" do
    assert ChatWeb.Origins.workspace?(URI.parse("http://acme.localhost:3000"))
    refute ChatWeb.Origins.workspace?(URI.parse("http://localhost:3000"))
    refute ChatWeb.Origins.workspace?(URI.parse("http://admin.localhost:3000"))
    refute ChatWeb.Origins.workspace?(URI.parse("http://a.b.localhost:3000"))
    refute ChatWeb.Origins.workspace?(URI.parse("https://evil.example"))
    refute ChatWeb.Origins.workspace?(URI.parse("https://acme.localhost.evil.example"))
  end
end
