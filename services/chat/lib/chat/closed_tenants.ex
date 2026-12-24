defmodule Chat.ClosedTenants do
  @moduledoc """
  Workspaces that are suspended right now. Suspending one ends its open connections at once and
  refuses new ones, even with a token issued a moment before. Every node hears the API's events
  itself, so this list is per node. It starts empty: after a restart the API's refusal to issue
  tokens to a suspended workspace is what keeps people out.
  """
  @table :chat_closed_tenants

  def init, do: :ets.new(@table, [:named_table, :public, :set, read_concurrency: true])

  def closed?(tenant), do: :ets.member(@table, tenant)

  def close(tenant) do
    :ets.insert(@table, {tenant})
    Phoenix.PubSub.local_broadcast(Chat.PubSub, topic(tenant), :tenant_closed)
  end

  def reopen(tenant), do: :ets.delete(@table, tenant)

  def topic(tenant), do: "control:" <> tenant
end
