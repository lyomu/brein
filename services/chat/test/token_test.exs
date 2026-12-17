defmodule Chat.TokenTest do
  use ExUnit.Case, async: true

  @secret "fixture-secret-0123456789abcdef0123456789"
  @claims %{"sub" => "m-1", "tenant" => "t-1", "slug" => "acme", "name" => "Amara Okafor"}

  test "accepts a fresh token with the right audience" do
    assert {:ok, %{"tenant" => "t-1"}} = Chat.Token.verify(Chat.Token.sign(@claims, @secret), @secret)
  end

  test "rejects a wrong secret, expiry, audience or missing claims" do
    assert :error = Chat.Token.verify(Chat.Token.sign(@claims, @secret), String.duplicate("x", 40))
    assert :error = Chat.Token.verify(Chat.Token.sign(@claims, @secret, -1), @secret)
    assert :error = Chat.Token.verify(Chat.Token.sign(Map.put(@claims, "aud", "other"), @secret), @secret)
    assert :error = Chat.Token.verify(Chat.Token.sign(Map.delete(@claims, "tenant"), @secret), @secret)
    assert :error = Chat.Token.verify("not.a.token", @secret)
  end
end
