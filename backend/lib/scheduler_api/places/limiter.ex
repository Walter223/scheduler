defmodule SchedulerApi.Places.Limiter do
  @moduledoc "Per-node, fixed-minute provider budget. Counters contain only actor IDs and counts."
  use GenServer
  def start_link(_), do: GenServer.start_link(__MODULE__, nil, name: __MODULE__)
  def allow?(actor), do: GenServer.call(__MODULE__, {:take, actor})
  def init(_), do: {:ok, {nil, %{}, 0}}

  def handle_call({:take, actor}, _, state) do
    {allowed, next} = take(actor, div(System.monotonic_time(:second), 60), state)
    {:reply, allowed, next}
  end

  @doc false
  def take(actor, now, {minute, counts, total}) do
    {counts, total} = if minute == now, do: {counts, total}, else: {%{}, 0}
    used = Map.get(counts, actor, 0)

    if used < 40 and total < 400 do
      {true, {now, Map.put(counts, actor, used + 1), total + 1}}
    else
      {false, {now, counts, total}}
    end
  end
end
