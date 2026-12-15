defmodule SchedulerApiWeb.BusinessOnboardingControllerTest do
  use SchedulerApiWeb.ConnCase, async: false
  import SchedulerApi.AccountsFixtures
  import SchedulerApi.AdminAccessFixtures
  import SchedulerApi.ShopsFixtures
  alias SchedulerApi.Accounts
  alias SchedulerApiWeb.BrowserSession

  setup do
    shop = shop_fixture()
    owner = active_user_fixture()
    grant_fixture(owner, shop, :business_owner)
    {session, token} = session_fixture(owner)

    %{
      shop: shop,
      owner: owner,
      session: session,
      token: token,
      path: "/api/admin/businesses/#{shop.business_id}/onboarding"
    }
  end

  defp auth(token), do: put_req_cookie(build_conn(), BrowserSession.session_name(), token)

  defp write(c, method, body, opts \\ []) do
    csrf = auth(c.token) |> get("/api/me") |> json_response(200) |> Map.get("csrf_token")

    conn =
      auth(c.token)
      |> put_req_header("content-type", "application/json")
      |> put_req_header("origin", Keyword.get(opts, :origin, "http://localhost:5173"))

    conn =
      if Keyword.get(opts, :csrf, true) && csrf,
        do: put_req_header(conn, "x-csrf-token", csrf),
        else: conn

    if method == :post,
      do: post(conn, c.path, Jason.encode!(body)),
      else: put(conn, c.path, Jason.encode!(body))
  end

  test "private street search binds a selection to the Owner, country and search session", c do
    path = c.path <> "/address-lookup"
    c = %{c | path: path}
    token = Ecto.UUID.generate()
    body = %{"country" => "MX", "session" => token, "input" => "Calle Ejemplo"}
    assert write(c, :post, body).status == 503
    Application.put_env(:scheduler_api, :places_key, "fixture")

    adapter = fn req ->
      assert Req.Request.get_header(req, "x-goog-api-key") == ["fixture"]
      assert req.url.host == "places.googleapis.com"

      result =
        case req.method do
          :post ->
            assert req.url.path == "/v1/places:autocomplete"
            assert Jason.decode!(req.body)["sessionToken"] == token
            assert Jason.decode!(req.body)["includedRegionCodes"] == ["mx"]

            %{
              "suggestions" => [
                %{
                  "placePrediction" => %{
                    "placeId" => "fixture1",
                    "text" => %{"text" => "Calle Ejemplo"}
                  }
                }
              ]
            }

          :get ->
            assert req.url.path == "/v1/places/fixture1"
            assert URI.decode_query(req.url.query)["sessionToken"] == token

            %{
              "addressComponents" => [
                %{"shortText" => "MX", "types" => ["country"]},
                %{"longText" => "01000", "types" => ["postal_code"]},
                %{"longText" => "Calle Ejemplo", "types" => ["route"]}
              ]
            }
        end

      {req, Req.Response.new(status: 200, body: result)}
    end

    Process.put(SchedulerApi.PlacesFixture, adapter)

    Application.put_env(:scheduler_api, :places_test_transport,
      adapter: SchedulerApi.PlacesFixture
    )

    on_exit(fn ->
      Application.delete_env(:scheduler_api, :places_key)
      Application.delete_env(:scheduler_api, :places_test_transport)
    end)

    assert write(c, :post, body, csrf: false).status == 403

    assert write(
             %{c | path: String.replace(path, "/#{c.shop.business_id}/", "/99999999/")},
             :post,
             body
           ).status == 403

    assert write(c, :post, %{body | "country" => "FR"}).status == 422
    resp = write(c, :post, body)
    assert get_resp_header(resp, "cache-control") == ["no-store"]
    [%{"selection" => choice, "label" => "Calle Ejemplo"}] = json_response(resp, 200)["data"]
    details = body |> Map.delete("input") |> Map.put("selection", choice)
    assert write(c, :post, %{details | "session" => Ecto.UUID.generate()}).status == 422

    assert json_response(write(c, :post, details), 200)["data"] == %{
             "country_code" => "MX",
             "postal_code" => "01000",
             "address_line1" => "Calle Ejemplo"
           }

    Process.put(SchedulerApi.PlacesFixture, fn req ->
      {req, Req.Response.new(status: 429, body: "private provider error")}
    end)

    assert json_response(write(c, :post, body), 503) == %{"error" => "lookup_unavailable"}
  end

  test "private authenticated Owner API starts, saves and resumes without side effects", c do
    assert get(build_conn(), c.path).status == 401
    assert write(c, :post, %{}, csrf: false).status == 403
    assert write(c, :post, %{}, origin: "https://evil.invalid").status == 403
    response = write(c, :post, %{})
    d = json_response(response, 200)["data"]
    assert get_resp_header(response, "cache-control") == ["no-store"]
    assert json_response(get(auth(c.token), c.path), 200)["data"] == d

    attrs = %{
      revision: d["revision"],
      request_id: Ecto.UUID.generate(),
      state: "locations",
      proposal: d["proposal"]
    }

    saved = write(c, :put, attrs) |> json_response(200) |> Map.fetch!("data")
    assert saved["state"] == "locations"
    assert write(c, :put, Map.put(attrs, :request_id, Ecto.UUID.generate())).status == 409
    assert write(c, :put, Map.put(attrs, :owner_id, c.owner.id)).status == 422
    assert json_response(write(c, :put, attrs), 200)["data"] == saved
    assert json_response(get(auth(c.token), c.path), 200)["data"] == saved
  end

  test "Manager denial, wrong business and revoked cookie", c do
    manager = active_user_fixture()
    grant_fixture(manager, c.shop, :business_manager)
    {_s, t} = session_fixture(manager)
    assert get(auth(t), c.path).status == 403
    other = other_business_price_fixture().shop

    assert get(auth(c.token), "/api/admin/businesses/#{other.business_id}/onboarding").status ==
             403

    Accounts.revoke_session(c.session, :logout)
    assert get(auth(c.token), c.path).status == 401
  end
end
