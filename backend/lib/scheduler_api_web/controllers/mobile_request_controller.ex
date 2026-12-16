defmodule SchedulerApiWeb.MobileRequestController do
  use SchedulerApiWeb, :controller
  alias SchedulerApi.Appointments.MobileRequests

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
