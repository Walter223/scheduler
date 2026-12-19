defmodule SchedulerApiWeb.MobileRequestController do
  use SchedulerApiWeb, :controller
  alias SchedulerApi.Appointments.MobileRequests

  def settings(conn, _), do: settings_response(conn, &MobileRequests.settings/2)

  def save_settings(conn, _) do
    settings_response(conn, fn user, business ->
      MobileRequests.save_settings(user, business, conn.body_params)
    end)
  end

  defp settings_response(conn, action) do
    with {:ok, business} <- parse_id(conn.path_params["business_id"]),
         {:ok, data} <- action.(conn.assigns.magnum_session.user, business) do
      json(conn, %{data: data})
    else
      {:error, errors} when is_map(errors) -> conn |> put_status(422) |> json(%{errors: errors})
      {:error, :forbidden} -> conn |> put_status(403) |> json(%{error: "forbidden"})
      _ -> conn |> put_status(422) |> json(%{error: "invalid_input"})
    end
  end

  def offers(conn, _) do
    conn
    |> put_resp_header("cache-control", "no-store")
    |> json(%{service_price_ids: MobileRequests.offers()})
  end

  def create(conn, _) do
    case MobileRequests.submit(conn.body_params) do
      {:ok, _} ->
        conn |> put_status(201) |> json(%{received: true})

      {:error, changeset} ->
        fields = Ecto.Changeset.traverse_errors(changeset, fn {message, _} -> message end)

        address_fields =
          for {:destination_address, {message, opts}} <- changeset.errors,
              key = opts[:field],
              into: %{},
              do: {key, message}

        conn |> put_status(422) |> json(%{errors: fields, address_errors: address_fields})
    end
  end

  def index(conn, %{"business_id" => business}) do
    with {:ok, id} <- parse_id(business),
         {:ok, before_id} <- cursor(conn.query_params),
         {:ok, data} <- MobileRequests.list(conn.assigns.magnum_session.user, id, before_id) do
      json(conn, %{data: data})
    else
      {:error, :forbidden} -> conn |> put_status(403) |> json(%{error: "forbidden"})
      _ -> conn |> put_status(422) |> json(%{error: "invalid_input"})
    end
  end

  def availability(conn, _) do
    with {:ok, business, request} <- request_ids(conn),
         %{"date" => date} = query when map_size(query) == 1 <- conn.query_params,
         {:ok, data} <-
           MobileRequests.available_times(
             conn.assigns.magnum_session.user,
             business,
             request,
             date
           ) do
      json(conn, %{data: data})
    else
      {:error, %{code: code}}
      when code in [:past_date, :outside_booking_window, :closed_sunday] ->
        conn |> put_status(422) |> json(%{error: code})

      {:error, reason} ->
        decision_error(conn, reason)

      _ ->
        decision_error(conn, :invalid_input)
    end
  end

  def decide(conn, _) do
    with {:ok, business, request} <- request_ids(conn),
         {:ok, action} <- decision(conn.body_params),
         {:ok, data} <-
           MobileRequests.decide(conn.assigns.magnum_session.user, business, request, action) do
      json(conn, %{data: data})
    else
      {:error, reason} -> decision_error(conn, reason)
      _ -> decision_error(conn, :invalid_input)
    end
  end

  defp request_ids(conn) do
    with {:ok, business} <- parse_id(conn.path_params["business_id"]),
         {:ok, request} <- parse_id(conn.path_params["request_id"]) do
      {:ok, business, request}
    end
  end

  defp decision(%{"decision" => "decline"} = body) when map_size(body) == 1, do: {:ok, :decline}

  defp decision(%{"decision" => "confirm", "starts_at" => time} = body)
       when map_size(body) == 2 and is_binary(time) and byte_size(time) <= 40 do
    with {:ok, starts_at, _} <- DateTime.from_iso8601(time),
         {0, _} <- starts_at.microsecond do
      {:ok, {:confirm, DateTime.truncate(starts_at, :second)}}
    end
  end

  defp decision(_), do: :error

  defp decision_error(conn, :forbidden),
    do: conn |> put_status(403) |> json(%{error: "forbidden"})

  defp decision_error(conn, reason) when reason in [:decision_conflict, :slot_unavailable],
    do: conn |> put_status(409) |> json(%{error: reason})

  defp decision_error(conn, _), do: conn |> put_status(422) |> json(%{error: "invalid_input"})

  defp cursor(query) when map_size(query) == 0, do: {:ok, nil}
  defp cursor(%{"before" => value} = query) when map_size(query) == 1, do: parse_id(value)
  defp cursor(_), do: :error

  defp parse_id(value) when is_binary(value) and byte_size(value) in 1..19 do
    case Integer.parse(value) do
      {id, ""} when id > 0 and id <= 9_223_372_036_854_775_807 -> {:ok, id}
      _ -> :error
    end
  end

  defp parse_id(_), do: :error
end
