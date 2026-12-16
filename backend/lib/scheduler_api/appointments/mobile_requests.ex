defmodule SchedulerApi.Appointments.MobileRequests do
  @moduledoc "Guest requests for explicitly enabled public services. Requests never reserve a slot."
  use Ecto.Schema
  import Ecto.Query
  import Ecto.Changeset
  alias SchedulerApi.{Address, Authorization, Catalog, Organizations, Repo}

  @contact ~w(customer_first_name customer_last_name customer_email customer_phone vehicle_make vehicle_model)a
  @input @contact ++ [:service_price_id, :destination_address, :arrival_instructions]
  @review @input ++ [:id, :inserted_at]

  schema "mobile_service_requests" do
    field :business_id, :integer
    field :shop_id, :integer
    field :service_price_id, :integer
    field :customer_first_name, :string, redact: true
    field :customer_last_name, :string, redact: true
    field :customer_email, :string, redact: true
    field :customer_phone, :string, redact: true
    field :vehicle_make, :string
    field :vehicle_model, :string
    field :destination_address, :map, redact: true
    field :arrival_instructions, :string, redact: true
    timestamps(type: :utc_datetime)
  end

  defp policy(%{status: :active, mobile_request_policy: %{"prices" => prices, "US" => codes}})
       when is_list(prices) and is_list(codes) and codes != [] do
    {Enum.filter(prices, &(is_integer(&1) and &1 > 0 and &1 <= 9_223_372_036_854_775_807)),
     Enum.filter(codes, &(is_binary(&1) and Regex.match?(~r/\A[0-9]{5}\z/, &1)))}
  end

  defp policy(_), do: {[], []}

  def offers do
    shop = Organizations.default_shop!()
    {prices, codes} = policy(shop)

    if codes == [] do
      []
    else
      Repo.all(
        from p in subquery(Catalog.service_price_query(shop)),
          where: p.id in ^prices,
          select: p.id
      )
    end
  end

  def submit(attrs) do
    shop = Organizations.default_shop!()

    changes =
      %__MODULE__{business_id: shop.business_id, shop_id: shop.id}
      |> cast(attrs, @input)
      |> validate_required(@contact ++ [:destination_address, :service_price_id])
      |> validate_format(:customer_email, ~r/\A[^\s@]+@[^\s@]+\.[^\s@]+\z/)
      |> validate_length(:arrival_instructions, max: 500, count: :codepoints)
      |> validate_change(:arrival_instructions, fn field, value ->
        if String.contains?(value, <<0>>), do: [{field, "must be valid text"}], else: []
      end)
      |> validate_address(shop)
      |> foreign_key_constraint(:service_price_id, name: :mobile_request_price_scope)

    changes = Enum.reduce(@contact, changes, &validate_length(&2, &1, max: 255))

    case changes do
      %Ecto.Changeset{valid?: true} ->
        {prices, _} = policy(shop)
        price = get_field(changes, :service_price_id)

        if price in prices and
             Repo.exists?(from p in Catalog.service_price_query(shop), where: p.id == ^price) do
          Repo.insert(changes, log: false)
        else
          {:error, add_error(changes, :service_price_id, "is unavailable for mobile requests")}
        end

      _ ->
        {:error, changes}
    end
  end

  defp validate_address(changes, shop) do
    validate_change(changes, :destination_address, fn field, address ->
      {_, codes} = policy(shop)

      cond do
        address["country_code"] != "US" ->
          [{field, {"Choose United States for this shop.", [field: "country_code"]}}]

        not Regex.match?(
          ~r/\A[0-9]{5}(?:-[0-9]{4})?\z/,
          to_string_if_binary(address["postal_code"])
        ) ->
          [{field, {"Enter a valid ZIP code.", [field: "postal_code"]}}]

        not Address.valid?(address) ->
          [{field, "Enter a complete service destination."}]

        String.slice(address["postal_code"], 0, 5) not in codes ->
          [
            {field,
             {"This ZIP code is outside the shop’s mobile service area.", [field: "postal_code"]}}
          ]

        true ->
          []
      end
    end)
  end

  defp to_string_if_binary(value) when is_binary(value), do: value
  defp to_string_if_binary(_), do: ""

  def list(user, business, before_id) do
    allowed = Authorization.authorized_shop_ids_query(user, :appointments_manage)

    scope =
      from s in SchedulerApi.Organizations.Shop,
        join: permitted in subquery(allowed),
        on: s.id == permitted.id,
        where: s.business_id == ^business,
        select: s.id

    if Repo.exists?(scope) do
      query =
        from r in __MODULE__,
          join: p in SchedulerApi.Catalog.ServicePrice,
          on: p.id == r.service_price_id,
          join: service in assoc(p, :service),
          join: shop in SchedulerApi.Organizations.Shop,
          on: shop.id == r.shop_id,
          where: r.business_id == ^business and r.shop_id in subquery(scope),
          order_by: [desc: r.id],
          limit: 51,
          select: map(r, ^@review),
          select_merge: %{service_name: service.name, shop_name: shop.name}

      rows = Repo.all(if before_id, do: from(r in query, where: r.id < ^before_id), else: query)
      requests = Enum.take(rows, 50)
      {:ok, %{requests: requests, next_before: if(length(rows) > 50, do: List.last(requests).id)}}
    else
      {:error, :forbidden}
    end
  end
end
