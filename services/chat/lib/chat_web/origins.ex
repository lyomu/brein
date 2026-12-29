defmodule ChatWeb.Origins do
  @moduledoc """
  Sockets are only accepted from a workspace page: the shared address app.<base domain>, where every
  company lives at /w/<company> (ADR 0052), or, until subdomains are removed, a company's old
  <tenant>.<base domain>. One label deep, never the bare domain or the platform admin host. Which
  company is then decided by the signed token, which the API gives only to a member who has that
  company open; the page's address is never trusted for it.
  """

  @not_workspaces ~w(admin www api chat)

  def workspace?(%URI{host: host}) when is_binary(host) do
    base = Application.get_env(:chat, :base_domain, "localhost") |> String.downcase()
    host = String.downcase(host)

    case String.split(host, "." <> base) do
      [label, ""] -> label != "" and not String.contains?(label, ".") and label not in @not_workspaces
      _ -> false
    end
  end

  def workspace?(_), do: false
end
