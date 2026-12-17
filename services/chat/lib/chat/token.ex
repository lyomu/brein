defmodule Chat.Token do
  @moduledoc """
  Verifies the one-minute HS256 tokens the API issues at POST /api/v1/realtime/token.
  Required claims: sub (membership id), tenant, slug, name, aud "cb-chat", exp.
  """

  @audience "cb-chat"

  @spec verify(term, term, integer) :: {:ok, map} | :error
  def verify(token, secret, now \\ System.system_time(:second))

  def verify(token, secret, now)
      when is_binary(token) and is_binary(secret) and byte_size(secret) >= 32 do
    with [header, payload, signature] <- String.split(token, "."),
         true <- Plug.Crypto.secure_compare(mac(secret, header <> "." <> payload), signature),
         {:ok, %{"alg" => "HS256"}} <- decode(header),
         {:ok, %{"exp" => exp} = claims} when is_integer(exp) and exp > now <- decode(payload),
         true <- audience_ok?(claims["aud"]),
         true <- Enum.all?(~w(sub tenant slug), &is_binary(claims[&1])) do
      {:ok, claims}
    else
      _ -> :error
    end
  end

  def verify(_token, _secret, _now), do: :error

  @doc "Signs claims the way the API does. Used by tests."
  def sign(claims, secret, ttl \\ 60) do
    now = System.system_time(:second)

    body =
      encode(%{alg: "HS256", typ: "JWT"}) <>
        "." <> encode(Map.merge(%{"aud" => @audience, "iat" => now, "exp" => now + ttl}, claims))

    body <> "." <> mac(secret, body)
  end

  defp audience_ok?(@audience), do: true
  defp audience_ok?(list) when is_list(list), do: @audience in list
  defp audience_ok?(_), do: false

  defp mac(secret, data),
    do: :crypto.mac(:hmac, :sha256, secret, data) |> Base.url_encode64(padding: false)

  defp encode(map), do: map |> Jason.encode!() |> Base.url_encode64(padding: false)

  defp decode(part) do
    with {:ok, json} <- Base.url_decode64(part, padding: false), do: Jason.decode(json)
  end
end
