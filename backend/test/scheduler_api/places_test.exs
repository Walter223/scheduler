defmodule SchedulerApi.PlacesTest do
  use ExUnit.Case, async: false
  alias SchedulerApi.{Places, PlacesFixture}

  setup do
    Application.put_env(:scheduler_api, :places_key, "fixture")
    Application.put_env(:scheduler_api, :places_test_transport, adapter: PlacesFixture)

    on_exit(fn ->
      Application.delete_env(:scheduler_api, :places_key)
      Application.delete_env(:scheduler_api, :places_test_transport)
    end)
  end

  test "US Details keeps leading zeroes and ZIP suffix, rejects mismatched country or extra attribution" do
    body = %{
      "addressComponents" => [
        %{"types" => ["country"], "shortText" => "US"},
        %{"types" => ["street_number"], "longText" => "12"},
        %{"types" => ["route"], "longText" => "Fictional Street"},
        %{"types" => ["postal_code"], "longText" => "02108"},
        %{"types" => ["postal_code_suffix"], "longText" => "0012"}
      ]
    }

    reply = fn data ->
      Process.put(PlacesFixture, fn req ->
        assert Req.Request.get_header(req, "x-goog-fieldmask") == [
                 "addressComponents,attributions"
               ]

        {req, Req.Response.new(status: 200, body: data)}
      end)
    end

    reply.(body)
    token = Ecto.UUID.generate()

    assert {:ok, %{"address_line1" => "12 Fictional Street", "postal_code" => "02108-0012"}} =
             Places.details("fixture", "US", token)

    assert {:error, :unavailable} = Places.details("fixture", "CA", token)
    reply.(Map.put(body, "attributions", [%{"provider" => "Fixture"}]))
    assert {:error, :unavailable} = Places.details("fixture", "US", token)
  end

  test "limiter bounds each actor and all actors on the node" do
    full =
      Enum.reduce(1..10, {nil, %{}, 0}, fn actor, initial ->
        exhausted =
          Enum.reduce(1..40, initial, fn _, state ->
            assert {true, next} = Places.Limiter.take(actor, 5, state)
            next
          end)

        assert {false, ^exhausted} = Places.Limiter.take(actor, 5, exhausted)
        exhausted
      end)

    assert {false, ^full} = Places.Limiter.take(11, 5, full)
    assert {true, {6, %{11 => 1}, 1}} = Places.Limiter.take(11, 6, full)
  end
end
