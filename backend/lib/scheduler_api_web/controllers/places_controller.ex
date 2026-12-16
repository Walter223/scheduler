defmodule SchedulerApiWeb.PlacesController do
  use SchedulerApiWeb, :controller
  alias SchedulerApi.{Places, Authorization}
  alias SchedulerApi.Organizations.Business

  def lookup(conn, _) do
    user = conn.assigns.magnum_session.user

    result =
      with {id, ""} when id > 0 and id <= 9_223_372_036_854_775_807 <-
             Integer.parse(conn.path_params["business_id"]),
           :ok <- Authorization.authorize(user, :access_manage, %Business{id: id}),
           true <- conn.query_params == %{},
           true <- Places.enabled?() || {:error, :unavailable},
           %{"country" => country, "session" => token} = body
           when country in ~w(US CA MX) and map_size(body) == 3 <- conn.body_params,
           {:ok, ^token} <- Ecto.UUID.cast(token),
           true <- Places.Limiter.allow?(user.id) || {:error, :limited} do
        lookup_address(body, {id, user.id, country, token})
      else
        {:error, reason} -> {:error, reason}
        _ -> {:error, :invalid}
      end

    case result do
      {:ok, data} ->
        json(conn, %{data: data})

      {:error, reason} ->
        {status, msg} =
          case reason do
            :forbidden -> {403, "forbidden"}
            :limited -> {429, "try_later"}
            :unavailable -> {503, "lookup_unavailable"}
            _ -> {422, "invalid_input"}
          end

        conn |> put_status(status) |> json(%{error: msg})
    end
  end

  defp lookup_address(%{"input" => input}, {_, _, country, token} = scope)
       when is_binary(input) and byte_size(input) in 3..240 do
    with {:ok, rows} <- Places.suggest(input, country, token) do
      {:ok,
       Enum.map(rows, fn {id, label} ->
         %{
           label: label,
           selection:
             Phoenix.Token.sign(SchedulerApiWeb.Endpoint, "places selection", {scope, id})
         }
       end)}
    end
  end

  defp lookup_address(%{"selection" => selection}, {_, _, country, token} = scope)
       when is_binary(selection) and byte_size(selection) < 2048 do
    case Phoenix.Token.verify(SchedulerApiWeb.Endpoint, "places selection", selection,
           max_age: 180
         ) do
      {:ok, {^scope, id}} -> Places.details(id, country, token)
      _ -> {:error, :invalid}
    end
  end

  defp lookup_address(_, _), do: {:error, :invalid}
end
