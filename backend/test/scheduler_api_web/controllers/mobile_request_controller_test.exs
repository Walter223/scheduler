defmodule SchedulerApiWeb.MobileRequestControllerTest do
  use SchedulerApiWeb.ConnCase, async: true
  import SchedulerApi.AccountsFixtures
  import SchedulerApi.AdminAccessFixtures
  import SchedulerApi.CatalogFixtures
  import SchedulerApi.ShopsFixtures
  alias SchedulerApi.{Organizations, Repo}
  alias SchedulerApi.Appointments.MobileRequests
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

  defp submit(path, body) do
    build_conn()
    |> put_req_header("content-type", "application/json")
    |> post(path, Jason.encode!(body))
  end

  defp session(shop, role) do
    user = active_user_fixture()
    grant_fixture(user, shop, role)
    {_, token} = session_fixture(user)
    put_req_cookie(build_conn(), BrowserSession.session_name(), token)
  end
end
