defmodule SchedulerApi.AddressTest do
  use ExUnit.Case, async: true
  alias SchedulerApi.Address

  @us %{
    "country_code" => "US",
    "address_line1" => "4 Test St",
    "city" => "Boston",
    "region" => "MA",
    "postal_code" => "02108"
  }
  @ca %{
    "country_code" => "CA",
    "address_line1" => "7 rue de l’Été",
    "address_line2" => "Bureau ②",
    "city" => "Montréal",
    "region" => "Québec",
    "postal_code" => "H2X 1Y4"
  }
  @mx %{
    "country_code" => "MX",
    "address_line1" => "Calle Año Nuevo 4",
    "district" => "San Ángel",
    "municipality" => "Álvaro Obregón",
    "city" => "Ciudad de México",
    "region" => "CDMX",
    "postal_code" => "01000"
  }

  test "manual addresses preserve Unicode, optional units and string postal codes" do
    for address <- [
          @us,
          @ca,
          @mx,
          Map.delete(@mx, "district"),
          %{@us | "postal_code" => "02108-1000"},
          %{@ca | "postal_code" => "h2x1y4"}
        ] do
      assert Address.valid?(address)
    end

    for address <- [@us, @ca, @mx], field <- ~w(address_line1 city region postal_code) do
      partial = Map.delete(address, field)
      assert Address.valid_draft?(partial)
      refute Address.valid?(partial)
    end

    refute Address.valid?(Map.delete(@mx, "municipality"))
  end

  test "unknown fields, controls, unsupported countries and malformed postal codes cannot enter drafts" do
    for invalid <- [
          nil,
          [],
          "legacy",
          %{},
          %{@us | "country_code" => "FR"},
          Map.put(@ca, "municipality", "private"),
          Map.put(@us, "district", "old"),
          Map.put(@us, "place_id", "foreign"),
          %{@us | "postal_code" => 2108},
          %{@us | "postal_code" => "02108\n"},
          %{@us | "postal_code" => "02108-1"},
          %{@ca | "postal_code" => "12345"},
          %{@ca | "postal_code" => "D1D 1D1"},
          %{@mx | "postal_code" => "01000-0000"},
          %{@mx | "address_line1" => " "},
          %{@ca | "address_line2" => String.duplicate("é", 201)},
          %{@us | "region" => %{}},
          %{@ca | "city" => "a\0b"}
        ] do
      refute Address.valid_draft?(invalid)
      refute Address.valid?(invalid)
    end
  end
end
