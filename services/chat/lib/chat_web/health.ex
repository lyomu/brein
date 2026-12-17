defmodule ChatWeb.Health do
  @moduledoc "GET /healthz for the container health check; anything else that isn't a socket is 404."
  import Plug.Conn

  def init(opts), do: opts

  def call(%Plug.Conn{request_path: "/healthz"} = conn, _opts) do
    conn
    |> put_resp_content_type("application/json")
    |> send_resp(200, ~s({"status":"ok"}))
    |> halt()
  end

  def call(conn, _opts), do: conn |> send_resp(404, "") |> halt()
end
