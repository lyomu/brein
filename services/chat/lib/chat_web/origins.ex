defmodule ChatWeb.Origins do
  @moduledoc """
  Sockets are only accepted from a workspace page, and every company's pages are on the shared
  address app.<base domain>, at /w/<company> (ADR 0052). Never the bare domain, the platform admin
  host or a company's old subdomain. Which company is decided by the signed token, which the API
  gives only to a member who has that company open; the page's address is never trusted for it.
  """

  @app "app"

  def workspace?(%URI{host: host}) when is_binary(host) do
    base = Application.get_env(:chat, :base_domain, "localhost") |> String.downcase()
    String.downcase(host) == @app <> "." <> base
  end

  def workspace?(_), do: false
end
