defmodule ChatWeb.Origins do
  @moduledoc """
  Sockets are only accepted from a workspace page: <tenant>.<base domain>, one label deep, never
  the bare domain or the platform admin host. Which tenant is then decided by the signed token.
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
