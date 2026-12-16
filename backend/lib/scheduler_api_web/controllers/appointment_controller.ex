defmodule SchedulerApiWeb.AppointmentController do
  use SchedulerApiWeb, :controller

  alias SchedulerApi.Appointments

  def destination(conn, %{"business_id" => business_id, "appointment_id" => appointment_id}) do
    with %{} = query when map_size(query) == 0 <- conn.query_params,
         {:ok, business} <- parse_id(business_id),
         {:ok, appointment} <- parse_id(appointment_id),
         {:ok, destination} <-
           Appointments.fetch_authorized_destination(
             conn.assigns.magnum_session.user,
             business,
             appointment
           ) do
      json(conn, %{data: destination})
    else
      {:error, :forbidden} ->
        conn |> put_status(403) |> json(%{error: "forbidden"})

      _ ->
        conn |> put_status(422) |> json(%{error: "invalid_input"})
    end
  end

  defp parse_id(value) when byte_size(value) in 1..19 do
    case Integer.parse(value) do
      {id, ""} when id > 0 and id <= 9_223_372_036_854_775_807 -> {:ok, id}
      _ -> :error
    end
  end

  defp parse_id(_), do: :error

  def index(conn, params) do
    opts = [limit: parse_limit(Map.get(params, "limit", 50)), cursor: Map.get(params, "cursor")]

    result =
      case conn.assigns[:magnum_session] do
        %SchedulerApi.Accounts.WebSession{} = session ->
          if Enum.any?(["shop_id", "business_id", "user_id"], &Map.has_key?(params, &1)),
            do: {:error, :forbidden},
            else: Appointments.list_authorized_upcoming_appointments(session, opts)

        _ ->
          {:error, :unauthenticated}
      end

    case result do
      {:ok, page} ->
        render(conn, :index, page: page)

      {:error, :unauthenticated} ->
        conn |> put_status(401) |> json(%{error: "authentication_required"})

      {:error, :forbidden} ->
        conn |> put_status(403) |> json(%{error: "forbidden"})

      {:error, error} ->
        conn
        |> put_status(:unprocessable_entity)
        |> render(:list_error, error: error)
    end
  end

  def create(conn, params) do
    case Appointments.create_appointment(params) do
      {:ok, appointment} ->
        conn
        |> put_status(:created)
        |> render(:show, appointment: appointment)

      {:error, %Ecto.Changeset{} = changeset} ->
        conn
        |> put_status(:unprocessable_entity)
        |> render(:error, changeset: changeset)
    end
  end

  # Translate HTTP strings only; the context owns range validation. Bounding
  # parsing also avoids converting arbitrarily large query strings to integers.
  defp parse_limit(value) when is_binary(value) and byte_size(value) <= 32 do
    case Integer.parse(value) do
      {limit, ""} -> limit
      _ -> value
    end
  end

  defp parse_limit(value), do: value
end
