defmodule Chat.Token do
  @moduledoc """
  Verifies the one-minute HS256 tokens the API issues.

  - Socket tokens (POST /api/v1/realtime/token): sub (membership id), tenant, slug, name,
    aud "cb-chat", exp.
  - Page tokens (POST /api/v1/wiki/pages/:id/realtime): sub, tenant, page, edit, aud "cb-page",
    exp. The API issues one only to people who may open the page.
  """

  @audience "cb-chat"
  @page_audience "cb-page"
  @room_audience "cb-room"

  @spec verify(term, term, integer) :: {:ok, map} | :error
  def verify(token, secret, now \\ System.system_time(:second)),
    do: check(token, secret, now, @audience, ~w(sub tenant slug))

  @spec verify_page(term, term, integer) :: {:ok, map} | :error
  def verify_page(token, secret, now \\ System.system_time(:second)) do
    case check(token, secret, now, @page_audience, ~w(sub tenant page)) do
      {:ok, %{"edit" => edit} = claims} when is_boolean(edit) -> {:ok, claims}
      _ -> :error
    end
  end

  @doc "A token to join one chat channel's room: sub, tenant, room, aud \"cb-room\"."
  @spec verify_room(term, term, integer) :: {:ok, map} | :error
  def verify_room(token, secret, now \\ System.system_time(:second)),
    do: check(token, secret, now, @room_audience, ~w(sub tenant room))

  defp check(token, secret, now, audience, required)
       when is_binary(token) and is_binary(secret) and byte_size(secret) >= 32 do
    with [header, payload, signature] <- String.split(token, "."),
         true <- Plug.Crypto.secure_compare(mac(secret, header <> "." <> payload), signature),
         {:ok, %{"alg" => "HS256"}} <- decode(header),
         {:ok, %{"exp" => exp} = claims} when is_integer(exp) and exp > now <- decode(payload),
         true <- audience_ok?(claims["aud"], audience),
         true <- Enum.all?(required, &is_binary(claims[&1])) do
      {:ok, claims}
    else
      _ -> :error
    end
  end

  defp check(_token, _secret, _now, _audience, _required), do: :error

  @doc "Signs claims the way the API does. Used by tests."
  def sign(claims, secret, ttl \\ 60) do
    now = System.system_time(:second)

    body =
      encode(%{alg: "HS256", typ: "JWT"}) <>
        "." <> encode(Map.merge(%{"aud" => @audience, "iat" => now, "exp" => now + ttl}, claims))

    body <> "." <> mac(secret, body)
  end

  defp audience_ok?(aud, wanted) when is_binary(aud), do: aud == wanted
  defp audience_ok?(list, wanted) when is_list(list), do: wanted in list
  defp audience_ok?(_, _), do: false

  defp mac(secret, data),
    do: :crypto.mac(:hmac, :sha256, secret, data) |> Base.url_encode64(padding: false)

  defp encode(map), do: map |> Jason.encode!() |> Base.url_encode64(padding: false)

  defp decode(part) do
    with {:ok, json} <- Base.url_decode64(part, padding: false), do: Jason.decode(json)
  end
end
