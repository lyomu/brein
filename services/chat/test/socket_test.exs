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

  defp page_token(page, opts \\ []) do
    Chat.Token.sign(
      %{
        "aud" => "cb-page",
        "sub" => Keyword.get(opts, :sub, "m-1"),
        "tenant" => Keyword.get(opts, :tenant, "t-1"),
        "page" => page,
        "edit" => Keyword.get(opts, :edit, true)
      },
      @secret
    )
  end

  defp page_socket(member \\ "m-1") do
    token = Chat.Token.sign(%{"sub" => member, "tenant" => "t-1", "slug" => "acme", "name" => member}, @secret)
    {:ok, socket} = connect(ChatWeb.MemberSocket, %{"token" => token})
    socket
  end

  describe "page channels" do
    test "open only with a page token for that page, tenant and person" do
      socket = page_socket()
      assert {:ok, _, _} = subscribe_and_join(socket, "page:p-1", %{"token" => page_token("p-1")})
      assert_push("presence_state", %{"m-1" => _})

      assert {:error, %{reason: "forbidden"}} = subscribe_and_join(socket, "page:p-2", %{"token" => page_token("p-1")})
      assert {:error, %{reason: "forbidden"}} =
               subscribe_and_join(socket, "page:p-1", %{"token" => page_token("p-1", tenant: "t-2")})
      assert {:error, %{reason: "forbidden"}} =
               subscribe_and_join(socket, "page:p-1", %{"token" => page_token("p-1", sub: "m-2")})
      assert {:error, %{reason: "forbidden"}} = subscribe_and_join(socket, "page:p-1", %{})
      # A socket token is not a page token.
      chat_token = Chat.Token.sign(%{"sub" => "m-1", "tenant" => "t-1", "slug" => "acme"}, @secret)
      assert {:error, %{reason: "forbidden"}} = subscribe_and_join(socket, "page:p-1", %{"token" => chat_token})
    end

    test "cursors go to everyone else on the page, and oversized ones are refused" do
      {:ok, _, a} = subscribe_and_join(page_socket("m-1"), "page:p-1", %{"token" => page_token("p-1")})
      {:ok, _, _b} = subscribe_and_join(page_socket("m-2"), "page:p-1", %{"token" => page_token("p-1", sub: "m-2", edit: false)})
      push(a, "awareness", %{"update" => "AQID"})
      assert_broadcast("awareness", %{"update" => "AQID", "from" => "m-1"})
      ref = push(a, "awareness", %{"update" => String.duplicate("A", 20_000)})
      assert_reply(ref, :error, %{reason: "unknown"})
    end

    test "edits from the API reach the page's channel, never the tenant's" do
      {:ok, _, _} = subscribe_and_join(page_socket(), "tenant:t-1", %{})
      {:ok, _, _} = subscribe_and_join(page_socket(), "page:p-1", %{"token" => page_token("p-1")})
      Chat.RedisBridge.relay(%{"tenantId" => "t-1", "type" => "wiki.update",
        "payload" => %{"pageId" => "p-1", "seq" => 4, "update" => "AQID", "by" => "m-2"}})
      assert_push("update", %{"seq" => 4, "update" => "AQID", "by" => "m-2"})
      refute_push("event", _, 100)

      Chat.RedisBridge.relay(%{"tenantId" => "t-1", "type" => "wiki.page_changed", "payload" => %{"pageId" => "p-1"}})
      assert_push("event", %{"type" => "wiki.page_changed"})
      assert_push("event", %{"type" => "wiki.page_changed"})
    end
  end
  describe "chat rooms" do
    defp room_token(room, opts \\ []) do
      Chat.Token.sign(
        %{
          "aud" => "cb-room",
          "sub" => Keyword.get(opts, :sub, "m-1"),
          "tenant" => Keyword.get(opts, :tenant, "t-1"),
          "room" => room
        },
        @secret
      )
    end

    test "open only with a room token for that room, tenant and person" do
      socket = page_socket()
      assert {:ok, _, _} = subscribe_and_join(socket, "room:c-1", %{"token" => room_token("c-1")})
      assert_push("presence_state", %{"m-1" => _})

      assert {:error, %{reason: "forbidden"}} = subscribe_and_join(socket, "room:c-2", %{"token" => room_token("c-1")})
      assert {:error, %{reason: "forbidden"}} = subscribe_and_join(socket, "room:c-1", %{"token" => room_token("c-1", tenant: "t-2")})
      assert {:error, %{reason: "forbidden"}} = subscribe_and_join(socket, "room:c-1", %{"token" => room_token("c-1", sub: "m-2")})
      assert {:error, %{reason: "forbidden"}} = subscribe_and_join(socket, "room:c-1", %{})
      # A page token is not a room token.
      assert {:error, %{reason: "forbidden"}} = subscribe_and_join(socket, "room:c-1", %{"token" => page_token("c-1")})
    end

    test "typing reaches the others in the room" do
      {:ok, _, a} = subscribe_and_join(page_socket("m-1"), "room:c-1", %{"token" => room_token("c-1")})
      {:ok, _, _b} = subscribe_and_join(page_socket("m-2"), "room:c-1", %{"token" => room_token("c-1", sub: "m-2")})
      push(a, "typing", %{})
      assert_broadcast("typing", %{"member" => "m-1"})
      ref = push(a, "something-else", %{})
      assert_reply(ref, :error, %{reason: "unknown"})
    end
  end
end
