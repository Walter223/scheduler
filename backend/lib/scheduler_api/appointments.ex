defmodule SchedulerApi.Appointments do
  @moduledoc """
  Creates and retrieves appointments using catalog price and duration snapshots.
  """

  import Ecto.Query

  alias SchedulerApi.{Address, Authorization, Repo, Catalog, Organizations}
  alias SchedulerApi.Accounts.User
  alias SchedulerApi.Organizations.Shop
  alias SchedulerApi.Appointments.{Appointment, Availability, JobAssignment}

  @shop_schedule_namespace -1

  @doc "Returns only the destination for an appointment the actor can manage or actively work."
  def fetch_authorized_destination(%User{} = user, business_id, appointment_id) do
    shops = Authorization.authorized_shop_ids_query(user, :appointments_read)
    jobs = Authorization.authorized_job_assignment_ids_query(user, :jobs_assigned_read)

    own_appointments =
      from j in JobAssignment,
        join: allowed in subquery(jobs),
        on: j.id == allowed.id,
        where: j.business_id == ^business_id,
        select: j.appointment_id

    destination =
      Repo.one(
        from a in Appointment,
          where: a.business_id == ^business_id and a.id == ^appointment_id,
          where:
            a.shop_id in subquery(from s in subquery(shops), select: s.id) or
              a.id in subquery(own_appointments),
          select: map(a, [:destination_address, :arrival_instructions])
      )

    if destination, do: {:ok, destination}, else: {:error, :forbidden}
  end

  @doc """
  Returns appointments ordered by start time and ID.
  """
  def list_appointments, do: list_appointments(Organizations.default_shop!())

  def list_appointments(%Shop{} = shop) do
    Repo.all(
      from a in Appointment,
        where: a.shop_id == ^shop.id and a.business_id == ^shop.business_id,
        order_by: [asc: a.starts_at, asc: a.id]
    )
  end

  @doc """
  Lists upcoming pending/confirmed appointments with their catalog associations.

  Options are a keyword list: `:limit` (integer 1..100, default 50), `:cursor`
  (an opaque token returned by the previous page, default nil), and `:now`
  (a DateTime, default UTC now captured once). The clock is normalized to UTC
  and truncated to seconds; starts exactly at that instant are included.

  Returns `{:ok, %{appointments: [...], has_more: boolean, next_cursor: token_or_nil}}`
  or `{:error, %{field: atom, message: string}}` for invalid options.
  The cursor is an unsigned, URL-safe encoding of the last `(starts_at, id)`;
  it identifies a position, not an authorization credential or frozen snapshot.
  Pass the same `:now` on subsequent pages when a fixed cutoff is desired.

  No availability rules or catalog price/duration replacements are applied.
  Default wrappers resolve the public Magnum shop; explicit Shop arguments are
  trusted server-side boundaries, not authorization or accepted HTTP ownership.
  """
  def list_upcoming_appointments(opts \\ []),
    do: list_upcoming_appointments(Organizations.default_shop!(), opts)

  def list_upcoming_appointments(%Shop{} = shop, opts) do
    query =
      from a in Appointment, where: a.shop_id == ^shop.id and a.business_id == ^shop.business_id

    paginate_upcoming(query, opts)
  end

  @doc "Session-backed admin read. Current session and complete grants are SQL predicates, never cached scopes."
  def list_authorized_upcoming_appointments(session, opts \\ [])

  def list_authorized_upcoming_appointments(session, opts),
    do: authorized_upcoming(session, opts, nil)

  def list_authorized_shop_appointments(session, %Shop{} = shop, opts),
    do: authorized_upcoming(session, opts, shop)

  defp authorized_upcoming(
         %SchedulerApi.Accounts.WebSession{id: id, user_id: user_id},
         opts,
         shop_filter
       )
       when is_integer(id) and is_integer(user_id) do
    now = DateTime.utc_now() |> DateTime.truncate(:second)

    sessions =
      from s in SchedulerApi.Accounts.WebSession,
        join: u in SchedulerApi.Accounts.User,
        on: u.id == s.user_id,
        where:
          s.id == ^id and s.user_id == ^user_id and is_nil(s.revoked_at) and
            s.idle_expires_at > ^now and s.absolute_expires_at > ^now and
            u.status == :active and u.email_verified == true,
        select: %{id: s.id}

    allowed =
      SchedulerApi.Authorization.authorized_shop_ids_query(
        %SchedulerApi.Accounts.User{id: user_id},
        :appointments_read
      )

    scopes =
      from shop in Shop,
        join: permitted in subquery(allowed),
        on: permitted.id == shop.id,
        join: session in subquery(sessions),
        on: true,
        select: %{id: shop.id, business_id: shop.business_id}

    scopes =
      if shop_filter,
        do:
          where(
            scopes,
            [s],
            s.id == ^shop_filter.id and s.business_id == ^shop_filter.business_id
          ),
        else: scopes

    cond do
      not Repo.exists?(sessions) ->
        {:error, :unauthenticated}

      not Repo.exists?(scopes) ->
        {:error, :forbidden}

      true ->
        query =
          from a in Appointment,
            join: scope in subquery(scopes),
            on: a.shop_id == scope.id and a.business_id == scope.business_id

        paginate_upcoming(query, opts)
    end
  end

  defp authorized_upcoming(_, _, _), do: {:error, :unauthenticated}

  defp paginate_upcoming(scoped_query, opts) do
    if is_list(opts) and Keyword.keyword?(opts) do
      with {:ok, limit} <- upcoming_limit(Keyword.get(opts, :limit, 50)),
           {:ok, cursor} <- upcoming_cursor(Keyword.get(opts, :cursor)),
           {:ok, now} <- upcoming_now(Keyword.get_lazy(opts, :now, &DateTime.utc_now/0)) do
        query =
          from a in scoped_query,
            where: a.starts_at >= ^now and a.status in [:pending, :confirmed],
            order_by: [asc: a.starts_at, asc: a.id],
            limit: ^(limit + 1),
            preload: [service_price: [:service, :vehicle_size]]

        rows = query |> after_upcoming_cursor(cursor) |> Repo.all()
        appointments = Enum.take(rows, limit)
        has_more = length(rows) > limit
        next_cursor = if has_more, do: encode_upcoming_cursor(List.last(appointments))

        {:ok, %{appointments: appointments, has_more: has_more, next_cursor: next_cursor}}
      end
    else
      {:error, %{field: :options, message: "must be a keyword list"}}
    end
  end

  defp upcoming_limit(limit) when is_integer(limit) and limit >= 1 and limit <= 100,
    do: {:ok, limit}

  defp upcoming_limit(_),
    do: {:error, %{field: :limit, message: "must be an integer from 1 to 100"}}

  defp upcoming_now(%DateTime{} = now) do
    {:ok, now |> DateTime.to_unix(:second) |> DateTime.from_unix!(:second)}
  end

  defp upcoming_now(_), do: {:error, %{field: :now, message: "must be a DateTime"}}

  defp upcoming_cursor(nil), do: {:ok, nil}

  defp upcoming_cursor(cursor) when is_binary(cursor) and byte_size(cursor) <= 512 do
    with {:ok, decoded} <- Base.url_decode64(cursor, padding: false),
         {:ok, [1, timestamp, id]} <- Jason.decode(decoded),
         true <- is_binary(timestamp),
         true <- is_integer(id) and id > 0 and id <= 9_223_372_036_854_775_807,
         {:ok, starts_at, _offset} <- DateTime.from_iso8601(timestamp),
         {0, _precision} <- starts_at.microsecond do
      {:ok, {DateTime.truncate(starts_at, :second), id}}
    else
      _ -> invalid_upcoming_cursor()
    end
  end

  defp upcoming_cursor(_), do: invalid_upcoming_cursor()

  defp invalid_upcoming_cursor,
    do: {:error, %{field: :cursor, message: "must be a valid upcoming-appointments cursor"}}

  defp encode_upcoming_cursor(appointment) do
    [1, DateTime.to_iso8601(appointment.starts_at), appointment.id]
    |> Jason.encode!()
    |> Base.url_encode64(padding: false)
  end

  defp after_upcoming_cursor(query, nil), do: query

  defp after_upcoming_cursor(query, {starts_at, id}) do
    from a in query,
      where: a.starts_at > ^starts_at or (a.starts_at == ^starts_at and a.id > ^id)
  end

  @doc """
  Returns an appointment, or nil when absent.
  """
  def get_appointment(id), do: get_appointment(Organizations.default_shop!(), id)

  def get_appointment(%Shop{} = shop, id),
    do:
      Repo.one(
        from a in Appointment,
          where: a.id == ^id and a.shop_id == ^shop.id and a.business_id == ^shop.business_id
      )

  @doc """
  Returns an appointment or raises Ecto.NoResultsError.
  """
  def get_appointment!(id), do: get_appointment!(Organizations.default_shop!(), id)

  def get_appointment!(%Shop{} = shop, id),
    do:
      Repo.one!(
        from a in Appointment,
          where: a.id == ^id and a.shop_id == ^shop.id and a.business_id == ^shop.business_id
      )

  @doc """
  Creates a pending appointment.

  Customer-supplied price, duration, and status are ignored.

  A transaction-level advisory lock serializes creation for the selected shop
  before availability is rechecked and the appointment is inserted. The PostgreSQL
  exclusion constraint remains the final overlap safety net, including buffers.

  Price and duration are copied from the selected service price and stored
  on the appointment as historical snapshots.
  """
  def create_appointment(attrs), do: create_appointment(Organizations.default_shop!(), attrs)

  def create_appointment(%Shop{} = shop, attrs) do
    input_changeset = Appointment.input_changeset(%Appointment{}, attrs)

    if public_destination_requested?(attrs) do
      {:error,
       Ecto.Changeset.add_error(
         input_changeset,
         :destination_address,
         "mobile booking is unavailable"
       )}
    else
      create_validated(shop, attrs, input_changeset)
    end
  end

  @doc """
  Trusted internal creation of a mobile appointment with an address snapshot.

  Callers must authorize the operation and establish mobile eligibility before
  calling. The existing shop slot, overlap and pricing rules still apply.
  This operation is not exposed through public booking.
  """
  def create_mobile_appointment(%Shop{} = shop, attrs, address, instructions \\ nil) do
    create_mobile(shop, attrs, address, instructions, :pending)
  end

  @doc "Confirms a previously accepted mobile request using the same slot and catalog checks."
  def confirm_mobile_appointment(%Shop{} = shop, attrs, address, instructions) do
    create_mobile(shop, attrs, address, instructions, :confirmed)
  end

  defp create_mobile(shop, attrs, address, instructions, status) do
    input =
      %Appointment{status: status}
      |> Appointment.input_changeset(attrs)
      |> Ecto.Changeset.put_change(:destination_address, address)
      |> Ecto.Changeset.validate_required(:destination_address)
      |> Ecto.Changeset.validate_change(:destination_address, fn field, value ->
        if Address.valid?(value), do: [], else: [{field, "must be a complete structured address"}]
      end)
      |> capture_instructions(instructions)

    create_validated(shop, attrs, input)
  end

  defp public_destination_requested?(attrs) do
    Enum.any?(
      [
        :destination_address,
        "destination_address",
        :arrival_instructions,
        "arrival_instructions"
      ],
      &Map.has_key?(attrs, &1)
    ) or
      Enum.any?(
        [:service_mode, "service_mode"],
        &(Map.get(attrs, &1, "in_shop") not in [:in_shop, "in_shop"])
      )
  end

  defp capture_instructions(input, nil), do: input

  defp capture_instructions(input, text) when is_binary(text) and byte_size(text) <= 2_000 do
    if String.valid?(text) and not String.contains?(text, <<0>>) do
      text = String.trim(text)

      input
      |> Ecto.Changeset.put_change(:arrival_instructions, if(text == "", do: nil, else: text))
      |> Ecto.Changeset.validate_length(:arrival_instructions, max: 500, count: :codepoints)
    else
      Ecto.Changeset.add_error(input, :arrival_instructions, "must be valid text")
    end
  end

  defp capture_instructions(input, _),
    do:
      Ecto.Changeset.add_error(
        input,
        :arrival_instructions,
        "must be text of up to 500 characters"
      )

  defp create_validated(shop, attrs, %Ecto.Changeset{valid?: true} = input),
    do: create_from_service_price(shop, input, attrs)

  defp create_validated(_, _, input), do: {:error, input}

  defp create_from_service_price(shop, input_changeset, attrs) do
    service_price_id =
      Ecto.Changeset.get_field(
        input_changeset,
        :service_price_id
      )

    Repo.transaction(fn ->
      # Reserve the negative single-bigint advisory-key namespace for scheduling:
      # key = -shop.id is collision-free for every positive PostgreSQL bigint ID.
      # PostgreSQL's two-int form only accepts 32-bit IDs; no truncation/hash is used.
      # Acquire before catalog row locks and the authoritative availability check.
      # Transaction lifetime applies to every caller, including future platform staff.
      Repo.query!("SELECT pg_advisory_xact_lock($1::bigint)", [@shop_schedule_namespace * shop.id])

      service_price =
        Repo.one(
          from price in Catalog.service_price_query(shop),
            where: price.id == ^service_price_id,
            lock: "FOR SHARE"
        )

      case service_price do
        nil ->
          input_changeset
          |> Ecto.Changeset.add_error(
            :service_price_id,
            "does not exist"
          )
          |> Repo.rollback()

        service_price ->
          insert_appointment(shop, service_price, attrs, input_changeset)
      end
    end)
  end

  defp insert_appointment(shop, service_price, attrs, input) do
    # Ownership always comes from the shop-validated, locked catalog row.
    appointment =
      %Appointment{
        business_id: service_price.business_id,
        shop_id: service_price.shop_id,
        status: Ecto.Changeset.get_field(input, :status),
        price_cents: service_price.price_cents,
        duration_minutes: service_price.duration_minutes,
        destination_address: Ecto.Changeset.get_field(input, :destination_address),
        arrival_instructions: Ecto.Changeset.get_field(input, :arrival_instructions)
      }

    changeset =
      Appointment.changeset(
        appointment,
        attrs
      )

    starts_at = Ecto.Changeset.get_field(changeset, :starts_at)

    case Availability.validate_slot_for_shop(shop, starts_at, service_price.duration_minutes) do
      :ok ->
        :ok

      {:error, error} ->
        changeset
        |> Ecto.Changeset.add_error(:starts_at, error.message)
        |> Repo.rollback()
    end

    # Keep the exclusion constraint as defense in depth, including for writes
    # that bypass this context and its shared scheduling lock.
    case Repo.insert(changeset, log: is_nil(appointment.destination_address)) do
      {:ok, appointment} ->
        appointment

      {:error, changeset} ->
        Repo.rollback(changeset)
    end
  end
end
