defmodule SchedulerApi.Places do
  @moduledoc "Transient street address lookup for Owner setup."
  @root "https://places.googleapis.com/v1/places"
  def enabled?, do: is_binary(key()) and key() != ""
  defp key, do: Application.get_env(:scheduler_api, :places_key)

  def suggest(input, country, token) do
    body = %{
      input: input,
      includedRegionCodes: [String.downcase(country)],
      includedPrimaryTypes: ["street_address", "premise", "subpremise"],
      sessionToken: token
    }

    with {:ok, data} <-
           request(
             :post,
             @root <> ":autocomplete",
             "suggestions.placePrediction.placeId,suggestions.placePrediction.text.text",
             json: body
           ) do
      {:ok,
       for(
         %{"placePrediction" => %{"placeId" => id, "text" => %{"text" => label}}} <-
           Enum.take(Map.get(data, "suggestions", []), 5),
         is_binary(id) and byte_size(id) <= 255 and Regex.match?(~r/\A[A-Za-z0-9_-]+\z/, id) and
           is_binary(label) and byte_size(label) <= 1024,
         do: {id, label}
       )}
    end
  end

  def details(id, country, token) do
    with {:ok, data} <-
           request(
             :get,
             @root <> "/" <> URI.encode(id, &URI.char_unreserved?/1),
             "addressComponents,attributions",
             params: [sessionToken: token]
           ),
         %{"addressComponents" => components} when is_list(components) <- data,
         true <- Map.get(data, "attributions", []) == [] do
      component = fn type, field ->
        Enum.find_value(components, fn c -> if type in (c["types"] || []), do: c[field] end)
      end

      if component.("country", "shortText") == country do
        road = component.("route", "longText")
        number = component.("street_number", "longText")

        street =
          if road,
            do:
              Enum.join(
                Enum.reject(
                  if(country == "MX", do: [road, number], else: [number, road]),
                  &is_nil/1
                ),
                " "
              )

        zip = component.("postal_code", "longText")
        suffix = component.("postal_code_suffix", "longText")

        address =
          %{
            "country_code" => country,
            "address_line1" => street,
            "city" => component.("locality", "longText"),
            "region" => component.("administrative_area_level_1", "shortText"),
            "postal_code" =>
              if((country == "US" and zip) && suffix, do: zip <> "-" <> suffix, else: zip),
            "district" => country == "MX" && component.("sublocality_level_1", "longText"),
            "municipality" =>
              country == "MX" && component.("administrative_area_level_2", "longText")
          }
          |> Map.reject(fn {_k, v} -> !is_binary(v) or v == "" end)

        if SchedulerApi.Address.valid_draft?(address),
          do: {:ok, address},
          else: {:error, :unavailable}
      else
        {:error, :unavailable}
      end
    else
      _ -> {:error, :unavailable}
    end
  end

  defp request(method, url, mask, options) do
    opts =
      [
        method: method,
        url: url,
        headers: [{"x-goog-api-key", key()}, {"x-goog-fieldmask", mask}],
        retry: false,
        redirect: false,
        receive_timeout: 3000,
        finch: [
          pool_timeout: 1500,
          request_timeout: 5000,
          conn_opts: [transport_opts: [timeout: 1500]]
        ]
      ] ++ options ++ Application.get_env(:scheduler_api, :places_test_transport, [])

    case Req.request(opts) do
      {:ok, %{status: 200, body: body}} when is_map(body) -> {:ok, body}
      _ -> {:error, :unavailable}
    end
  rescue
    _ -> {:error, :unavailable}
  end
end
