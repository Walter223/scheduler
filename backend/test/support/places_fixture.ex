defmodule SchedulerApi.PlacesFixture do
  @moduledoc false

  def run(request) do
    case Process.get(__MODULE__) do
      nil -> {request, Req.Response.new(status: 200, body: fixture(request))}
      handler -> handler.(request)
    end
  end

  defp fixture(%{method: :post}) do
    %{
      suggestions: [
        %{placePrediction: %{placeId: "fixtureCA", text: %{text: "100 Fictional Way, Montréal"}}}
      ]
    }
    |> Jason.encode!()
    |> Jason.decode!()
  end

  defp fixture(%{method: :get, url: %{path: "/v1/places/fixtureCA"}}) do
    %{
      "addressComponents" => [
        %{"types" => ["country"], "shortText" => "CA"},
        %{"types" => ["street_number"], "longText" => "100"},
        %{"types" => ["route"], "longText" => "Fictional Way"},
        %{"types" => ["locality"], "longText" => "Montréal"}
      ]
    }
  end
end
