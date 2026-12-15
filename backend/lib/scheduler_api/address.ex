defmodule SchedulerApi.Address do
  @moduledoc """
  Validates a manual North American address, independent of its owner or purpose.
  A partial draft may omit fields. Supplied fields must always be valid.
  This is a format check, not verification of deliverability or service area.
  """

  @limits %{
    "address_line1" => 200,
    "address_line2" => 200,
    "city" => 120,
    "region" => 120,
    "district" => 120,
    "municipality" => 120,
    "postal_code" => 10,
    "country_code" => 2
  }
  @postal %{
    "US" => ~r/\A[0-9]{5}(?:-[0-9]{4})?\z/,
    "CA" => ~r/\A[ABCEGHJ-NPRSTVXY][0-9][ABCEGHJ-NPRSTV-Z] ?[0-9][ABCEGHJ-NPRSTV-Z][0-9]\z/i,
    "MX" => ~r/\A[0-9]{5}\z/
  }

  def valid?(address) do
    valid_draft?(address) and
      Enum.all?(~w(address_line1 city region postal_code), &Map.has_key?(address, &1)) and
      (address["country_code"] != "MX" or Map.has_key?(address, "municipality"))
  end

  def valid_draft?(%{"country_code" => country} = address) when country in ~w(US CA MX) do
    Enum.all?(address, fn {key, value} ->
      is_map_key(@limits, key) and is_binary(value) and
        (country == "MX" or key not in ~w(district municipality)) and
        byte_size(value) <= 4 * @limits[key] and String.valid?(value) and
        String.length(value) <= @limits[key] and String.trim(value) != "" and
        not Regex.match?(~r/[\p{Cc}\p{Zl}\p{Zp}]/u, value) and
        (key != "postal_code" or Regex.match?(@postal[country], value))
    end)
  end

  def valid_draft?(_), do: false
end
