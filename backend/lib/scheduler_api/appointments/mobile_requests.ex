defmodule SchedulerApi.Appointments.MobileRequests do
  @moduledoc "Guest mobile requests and shop-scoped decisions. Only confirmation reserves a slot."
  use Ecto.Schema
  import Ecto.Query
  import Ecto.Changeset
  alias SchedulerApi.{Address, Appointments, Authorization, Catalog, Organizations, Repo}
  alias SchedulerApi.Appointments.{Appointment, Availability}
  alias SchedulerApi.Organizations.{Business, Shop}

  @contact ~w(customer_first_name customer_last_name customer_email customer_phone vehicle_make vehicle_model)a
  @input @contact ++ [:service_price_id, :destination_address, :arrival_instructions]
  @review @input ++ [:id, :shop_id, :inserted_at, :status, :appointment_id]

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
    field :status, Ecto.Enum, values: [:pending, :confirmed, :declined], default: :pending
    field :appointment_id, :integer
    field :decided_by_user_id, :integer
    field :decided_at, :utc_datetime
    timestamps(type: :utc_datetime)
  end

  defp configured(%{"prices" => prices, "US" => codes}) when is_list(prices) and is_list(codes) do
    {Enum.filter(prices, &price_id?/1), Enum.filter(codes, &zip?/1)}
  end

  defp configured(_), do: {[], []}
  defp price_id?(id), do: is_integer(id) and id > 0 and id <= 9_223_372_036_854_775_807
  defp zip?(zip), do: is_binary(zip) and Regex.match?(~r/\A[0-9]{5}\z/, zip)

  defp policy(%Shop{status: :active, mobile_request_policy: policy}) when is_map(policy) do
    if Map.get(policy, "enabled", true) == true, do: configured(policy), else: {[], []}
  end

  defp policy(_), do: {[], []}

  defp current_prices(shop) do
    from p in Catalog.service_price_query(shop),
      join: business in Business,
      on: business.id == p.business_id,
      where: business.status == :active
  end

  # The business in the URL is a scope check. The checkout shop is resolved on the server.
  def settings(user, business_id) do
    with {:ok, shop} <- settings_shop(user, business_id) do
      {:ok, settings_data(shop)}
    end
  end

  def save_settings(user, business_id, attrs) do
    Repo.transaction(fn ->
      with {:ok, shop} <- settings_shop(user, business_id),
           shop = Repo.one!(from s in Shop, where: s.id == ^shop.id, lock: "FOR UPDATE"),
           true <- shop.status == :active,
           :ok <- Authorization.authorize(user, :business_manage, %Business{id: business_id}),
           {:ok, policy} <- validate_settings(shop, attrs) do
        shop |> change(mobile_request_policy: policy) |> Repo.update!() |> settings_data()
      else
        false -> Repo.rollback(:forbidden)
        {:error, reason} -> Repo.rollback(reason)
      end
    end)
  end

  defp settings_shop(user, business_id) do
    shop = Organizations.default_shop!()

    with true <- shop.business_id == business_id and shop.status == :active,
         :ok <- Authorization.authorize(user, :business_manage, %Business{id: business_id}) do
      {:ok, shop}
    else
      _ -> {:error, :forbidden}
    end
  end

  defp settings_data(shop) do
    options =
      Repo.all(
        from [p, service, size] in exclude(current_prices(shop), :select),
          order_by: [service.name, size.sort_order, size.name, p.id],
          select: %{
            id: p.id,
            service: service.name,
            vehicle: size.name,
            price_cents: p.price_cents
          }
      )

    {prices, codes} = configured(shop.mobile_request_policy)
    selected = Enum.filter(options, &(&1.id in prices)) |> Enum.map(& &1.id)
    {offered, _} = policy(shop)

    %{
      shop_name: shop.name,
      options: options,
      enabled: codes != [] and Enum.any?(selected, &(&1 in offered)),
      price_ids: selected,
      zip_codes: Enum.uniq(codes)
    }
  end

  defp validate_settings(
         shop,
         %{"enabled" => enabled, "price_ids" => prices, "zip_codes" => codes} = attrs
       )
       when map_size(attrs) == 3 and is_boolean(enabled) and is_list(prices) and is_list(codes) do
    prices = Enum.uniq(prices)
    codes = Enum.uniq(codes)

    cond do
      (enabled and prices == []) or not Enum.all?(prices, &price_id?/1) ->
        {:error,
         %{price_ids: "Choose at least one eligible service and vehicle combination to enable."}}

      (enabled and codes == []) or not Enum.all?(codes, &zip?/1) ->
        {:error, %{zip_codes: "Enter five-digit US ZIP codes, such as 02108."}}

      Repo.aggregate(from(p in subquery(current_prices(shop)), where: p.id in ^prices), :count) !=
          length(prices) ->
        {:error, %{price_ids: "Choose only current combinations for this shop."}}

      true ->
        {:ok, %{"enabled" => enabled, "prices" => prices, "US" => codes}}
    end
  end

  defp validate_settings(_, _),
    do: {:error, %{settings: "Submit an on/off choice, price IDs and ZIP codes."}}

  def offers do
    shop = Organizations.default_shop!()
    {prices, codes} = policy(shop)

    if codes == [] do
      []
    else
      Repo.all(
        from p in subquery(current_prices(shop)),
          where: p.id in ^prices,
          select: p.id
      )
    end
  end

  def submit(attrs) do
    public_shop = Organizations.default_shop!()

    Repo.transaction(fn ->
      shop = Repo.one!(from s in Shop, where: s.id == ^public_shop.id, lock: "FOR SHARE")

      case submit_for_shop(shop, attrs) do
        {:ok, request} -> request
        {:error, changeset} -> Repo.rollback(changeset)
      end
    end)
  end

  defp submit_for_shop(shop, attrs) do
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
             Repo.exists?(from p in current_prices(shop), where: p.id == ^price) do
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

  defp shop_scope(user, business) do
    allowed = Authorization.authorized_shop_ids_query(user, :appointments_manage)

    from s in Shop,
      join: permitted in subquery(allowed),
      on: s.id == permitted.id,
      where: s.business_id == ^business,
      select: s.id
  end

  def list(user, business, before_id) do
    scope = shop_scope(user, business)

    if Repo.exists?(scope) do
      query =
        from r in __MODULE__,
          join: p in SchedulerApi.Catalog.ServicePrice,
          on: p.id == r.service_price_id,
          join: service in assoc(p, :service),
          join: shop in Shop,
          on: shop.id == r.shop_id,
          left_join: a in Appointment,
          on:
            a.id == r.appointment_id and a.business_id == r.business_id and a.shop_id == r.shop_id,
          where: r.business_id == ^business and r.shop_id in subquery(scope),
          order_by: [desc: r.id],
          limit: 51,
          select: map(r, ^@review),
          select_merge: %{
            service_name: service.name,
            shop_name: shop.name,
            shop_timezone: shop.timezone,
            starts_at: a.starts_at
          }

      page = if before_id, do: from(r in query, where: r.id < ^before_id), else: query
      rows = Repo.all(page, log: false)
      requests = Enum.take(rows, 50)
      {:ok, %{requests: requests, next_before: if(length(rows) > 50, do: List.last(requests).id)}}
    else
      {:error, :forbidden}
    end
  end

  def available_times(user, business, id, date) do
    case Repo.one(scoped_request(user, business, id), log: false) do
      %__MODULE__{status: :pending} = request ->
        Availability.start_times_for_shop(
          Repo.get!(Shop, request.shop_id),
          date,
          request.service_price_id
        )

      %__MODULE__{} ->
        {:error, :decision_conflict}

      nil ->
        {:error, :forbidden}
    end
  end

  def decide(user, business, id, action) do
    Repo.transaction(fn ->
      query = scoped_request(user, business, id)

      with %__MODULE__{} = request <- Repo.one(from(r in query, lock: "FOR UPDATE"), log: false),
           shop = Repo.get!(Shop, request.shop_id),
           :ok <- Authorization.authorize(user, :appointments_manage, shop),
           {:ok, result} <- apply_decision(request, shop, user.id, action) do
        result
      else
        nil -> Repo.rollback(:forbidden)
        {:error, reason} -> Repo.rollback(reason)
      end
    end)
  end

  defp scoped_request(user, business, id) do
    from r in __MODULE__,
      where: r.id == ^id and r.business_id == ^business,
      where: r.shop_id in subquery(shop_scope(user, business))
  end

  defp apply_decision(%{status: :pending} = request, shop, actor, {:confirm, starts_at}) do
    attrs = request |> Map.take(@contact ++ [:service_price_id]) |> Map.put(:starts_at, starts_at)

    case Appointments.confirm_mobile_appointment(
           shop,
           attrs,
           request.destination_address,
           request.arrival_instructions
         ) do
      {:ok, appointment} ->
        save_decision(request, actor, :confirmed, appointment)

      {:error, changeset} ->
        {:error,
         if(Keyword.has_key?(changeset.errors, :starts_at),
           do: :slot_unavailable,
           else: :invalid_input
         )}
    end
  end

  defp apply_decision(%{status: :pending} = request, _shop, actor, :decline),
    do: save_decision(request, actor, :declined, nil)

  defp apply_decision(%{status: :confirmed} = request, _shop, _actor, {:confirm, starts_at}) do
    appointment = Repo.get!(Appointment, request.appointment_id, log: false)

    if DateTime.compare(appointment.starts_at, starts_at) == :eq,
      do: {:ok, decision(request, appointment)},
      else: {:error, :decision_conflict}
  end

  defp apply_decision(%{status: :declined} = request, _shop, _actor, :decline),
    do: {:ok, decision(request, nil)}

  defp apply_decision(_, _, _, _), do: {:error, :decision_conflict}

  defp save_decision(request, actor, status, appointment) do
    request =
      request
      |> change(%{
        status: status,
        appointment_id: appointment && appointment.id,
        decided_by_user_id: actor,
        decided_at: DateTime.utc_now(:second)
      })
      |> Repo.update!(log: false)

    {:ok, decision(request, appointment)}
  end

  defp decision(request, appointment) do
    %{
      status: request.status,
      appointment_id: request.appointment_id,
      starts_at: appointment && appointment.starts_at
    }
  end
end
