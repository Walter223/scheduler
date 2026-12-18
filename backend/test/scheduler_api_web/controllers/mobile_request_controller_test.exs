defmodule SchedulerApiWeb.MobileRequestControllerTest do
  use SchedulerApiWeb.ConnCase, async: true
  import SchedulerApi.AccountsFixtures
  import SchedulerApi.AdminAccessFixtures
  import SchedulerApi.CatalogFixtures
  import SchedulerApi.ShopsFixtures
  alias SchedulerApi.{Organizations, Repo}
  alias SchedulerApi.Appointments.{Appointment, Availability, MobileRequests}
  alias SchedulerApiWeb.BrowserSession

  test "mobile requests require an enabled price and persist only within the configured shop" do
    price = service_price_fixture()
    shop = Organizations.default_shop!()
    path = "/api/mobile-service-requests"

    destination = %{
      "address_line1" => "42 Fictional Way",
      "city" => "Boston",
      "region" => "MA",
      "postal_code" => "02108",
      "country_code" => "US"
    }

    body = %{
      "service_price_id" => price.id,
      "customer_first_name" => "River",
      "customer_last_name" => "Guest",
      "customer_email" => "river@example.invalid",
      "customer_phone" => "303-555-0100",
      "vehicle_make" => "QA",
      "vehicle_model" => "Preview",
      "destination_address" => destination,
      "arrival_instructions" => "Use the side gate."
    }

    assert json_response(get(build_conn(), "/api/mobile-service-offers"), 200) == %{
             "service_price_ids" => []
           }

    assert json_response(submit(path, body), 422)
    foreign = other_business_price_fixture()

    shop =
      Repo.update!(
        Ecto.Changeset.change(shop,
          mobile_request_policy: %{"prices" => [price.id, foreign.price.id], "US" => ["02108"]}
        )
      )

    assert json_response(get(build_conn(), "/api/mobile-service-offers"), 200) == %{
             "service_price_ids" => [price.id]
           }

    assert json_response(submit(path, Map.put(body, "service_price_id", foreign.price.id)), 422)

    for {field, value} <- [
          {"postal_code", "2108"},
          {"postal_code", "90210"},
          {"country_code", "CA"}
        ] do
      assert json_response(
               submit(
                 path,
                 Map.put(body, "destination_address", Map.put(destination, field, value))
               ),
               422
             )["address_errors"][field]
    end

    assert Repo.aggregate(MobileRequests, :count) == 0
    assert json_response(submit(path, body), 201) == %{"received" => true}
    review = "/api/admin/businesses/#{shop.business_id}/mobile-service-requests"

    assert json_response(get(build_conn(), review), 401)
    assert json_response(get(session(foreign.shop, :business_owner), review), 403)
    assert json_response(get(session(shop, :employee), review), 403)

    for role <- [:business_owner, :shop_manager] do
      conn = get(session(shop, role), review)
      assert get_resp_header(conn, "cache-control") == ["no-store"]

      assert %{
               "data" => %{
                 "requests" => [
                   %{
                     "destination_address" => ^destination,
                     "arrival_instructions" => "Use the side gate."
                   }
                 ]
               }
             } =
               json_response(conn, 200)
    end
  end

  test "shop-scoped decisions require a session, CSRF and the request shop grant" do
    {shop, request, date, _} = pending_request()
    other_shop = shop_fixture(%{business_id: shop.business_id})
    foreign = other_business_price_fixture()
    path = request_path(shop, request)
    assert json_response(post(build_conn(), path <> "/decision"), 401)

    for {scope, role} <- [
          {foreign.shop, :business_owner},
          {other_shop, :shop_manager},
          {shop, :employee}
        ] do
      assert json_response(get(session(scope, role), path <> "/availability?date=#{date}"), 403)
      assert json_response(decide(session(scope, role), path, %{decision: "decline"}), 403)
    end

    assert json_response(
             decide(session(shop, :business_owner), request_path(foreign.shop, request), %{
               decision: "decline"
             }),
             403
           )

    assert json_response(post(session(shop, :shop_manager), path <> "/decision"), 403)

    assert json_response(
             get(session(shop, :shop_manager), path <> "/availability?date=#{date}"),
             200
           )["data"]["starts"] != []

    assert Repo.get!(MobileRequests, request.id).status == :pending
  end

  test "declining is durable and idempotent and creates no appointment" do
    {shop, request, _, starts_at} = pending_request()
    path = request_path(shop, request)
    count = Repo.aggregate(Appointment, :count)
    actor = actor(shop, :shop_manager)
    body = %{decision: "decline"}
    expected = %{"data" => %{"status" => "declined", "appointment_id" => nil, "starts_at" => nil}}
    assert json_response(decide(actor.conn, path, body), 200) == expected
    saved = Repo.get!(MobileRequests, request.id)
    assert saved.decided_by_user_id == actor.id and saved.decided_at
    assert json_response(decide(session(shop, :business_owner), path, body), 200) == expected
    assert Repo.get!(MobileRequests, request.id) == saved

    assert json_response(
             decide(actor.conn, path, %{decision: "confirm", starts_at: starts_at}),
             409
           )["error"] == "decision_conflict"

    assert Repo.aggregate(Appointment, :count) == count
  end

  test "confirming twice returns one confirmed appointment and preserves the original decision" do
    {shop, request, _, starts_at} = pending_request()
    path = request_path(shop, request)
    manager = actor(shop, :shop_manager)
    body = %{decision: "confirm", starts_at: starts_at}
    count = Repo.aggregate(Appointment, :count)

    assert %{
             "data" => %{
               "status" => "confirmed",
               "appointment_id" => id,
               "starts_at" => ^starts_at
             }
           } =
             json_response(decide(manager.conn, path, body), 200)

    appointment = Repo.get!(Appointment, id)
    assert appointment.status == :confirmed
    assert appointment.business_id == shop.business_id and appointment.shop_id == shop.id
    assert appointment.service_price_id == request.service_price_id
    assert appointment.destination_address == request.destination_address
    assert appointment.arrival_instructions == request.arrival_instructions
    assert appointment.customer_email == request.customer_email
    saved = Repo.get!(MobileRequests, request.id)

    assert saved.appointment_id == id and saved.decided_by_user_id == manager.id and
             saved.decided_at

    owner = session(shop, :business_owner)
    assert json_response(decide(owner, path, body), 200)["data"]["appointment_id"] == id

    assert json_response(decide(owner, path, %{body | starts_at: "2030-01-01T16:00:00Z"}), 409)[
             "error"
           ] == "decision_conflict"

    assert json_response(decide(owner, path, %{decision: "decline"}), 409)["error"] ==
             "decision_conflict"

    assert Repo.get!(MobileRequests, request.id) == saved
    assert Repo.aggregate(Appointment, :count) == count + 1
  end

  test "an occupied slot leaves the competing request pending and unaudited" do
    {shop, first, _, starts_at} = pending_request()

    second =
      Repo.insert!(%{
        first
        | id: nil,
          __meta__: %Ecto.Schema.Metadata{state: :built, source: "mobile_service_requests"}
      })

    owner = session(shop, :business_owner)
    body = %{decision: "confirm", starts_at: starts_at}
    count = Repo.aggregate(Appointment, :count)
    assert json_response(decide(owner, request_path(shop, first), body), 200)

    assert json_response(decide(owner, request_path(shop, second), body), 409)["error"] ==
             "slot_unavailable"

    assert %{status: :pending, appointment_id: nil, decided_by_user_id: nil, decided_at: nil} =
             Repo.get!(MobileRequests, second.id)

    assert Repo.aggregate(Appointment, :count) == count + 1
  end

  defp pending_request do
    price = service_price_fixture()
    shop = Organizations.default_shop!()

    date =
      Availability.local_datetime(DateTime.utc_now()) |> NaiveDateTime.to_date() |> Date.add(2)

    date = if Date.day_of_week(date) == 7, do: Date.add(date, 1), else: date

    shop =
      Repo.update!(
        Ecto.Changeset.change(shop,
          mobile_request_policy: %{"prices" => [price.id], "US" => ["02108"]}
        )
      )

    {:ok, request} =
      MobileRequests.submit(%{
        service_price_id: price.id,
        customer_first_name: "River",
        customer_last_name: "Guest",
        customer_email: "river@example.invalid",
        customer_phone: "303-555-0100",
        vehicle_make: "QA",
        vehicle_model: "Preview",
        arrival_instructions: "Use the side gate.",
        destination_address: %{
          "address_line1" => "42 Fictional Way",
          "city" => "Boston",
          "region" => "MA",
          "postal_code" => "02108",
          "country_code" => "US"
        }
      })

    {start, _} = Availability.business_hours(date)
    {shop, request, date, DateTime.to_iso8601(start)}
  end

  defp request_path(shop, request),
    do: "/api/admin/businesses/#{shop.business_id}/mobile-service-requests/#{request.id}"

  defp decide(conn, path, body) do
    %{resp_body: _} = me = get(conn, "/api/me")
    %{"csrf_token" => csrf} = json_response(me, 200)

    conn
    |> put_req_header("origin", "http://localhost:5173")
    |> put_req_header("x-csrf-token", csrf)
    |> put_req_header("content-type", "application/json")
    |> post(path <> "/decision", Jason.encode!(body))
  end

  defp submit(path, body) do
    build_conn()
    |> put_req_header("content-type", "application/json")
    |> post(path, Jason.encode!(body))
  end

  defp session(shop, role), do: actor(shop, role).conn

  defp actor(shop, role) do
    user = active_user_fixture()
    grant_fixture(user, shop, role)
    {_, token} = session_fixture(user)
    %{id: user.id, conn: put_req_cookie(build_conn(), BrowserSession.session_name(), token)}
  end
end
