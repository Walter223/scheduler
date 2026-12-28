# Test-only persistence oracles and positively owned public-booking fixtures.
# Loaded by the already guarded auth_e2e runner; never by the application.
defmodule SchedulerApi.QAE2E do
  import Ecto.Query
  alias SchedulerApi.{Repo, Organizations}
  alias SchedulerApi.Organizations.{Business, BusinessMembership, RoleAssignment}
  alias SchedulerApi.Catalog.{Service, ServicePrice, VehicleSize}
  alias SchedulerApi.Appointments.{Appointment, JobAssignment, JobAssignmentAuditEvent}

  @auth_databases ~w(scheduler_api_test_auth_e2e scheduler_api_test_auth_e2e_operations scheduler_api_test_auth_e2e_signup)

  def auth_database?(database), do: Mix.env() == :test and database in @auth_databases

  def guard!(fixture) do
    unless auth_database?(Repo.config()[:database]) and
             Regex.match?(~r/^magnum-bff-e2e-[0-9a-f]{32}$/, fixture["run_id"] || "") and
             fixture["issuer"] == "http://auth.magnum.test:8080/realms/" <> fixture["run_id"],
           do: raise("QA fixtures require an owned auth test run/database")
  end

  defp user!(fixture, kind) do
    identity = Enum.find(fixture["users"], &(&1["kind"] == kind))

    Repo.get_by!(SchedulerApi.Accounts.User,
      keycloak_issuer: fixture["issuer"],
      keycloak_subject: identity["subject"]
    )
  end

  defp assert!(value, message), do: if(!value, do: raise("QA persistence assertion: " <> message))
  defp marker(f), do: "QA-1 public booking " <> f["run_id"]
  defp path, do: System.fetch_env!("BFF_E2E_FIXTURE") <> ".qa-booking"

  def booking_fixture_date(denver_today) do
    date = Date.add(denver_today, 14)
    if Date.day_of_week(date) == 7, do: Date.add(date, 1), else: date
  end

  def prepare_booking(f) do
    guard!(f)
    assert!(!File.exists?(path()), "booking lease already exists")
    user = user!(f, "golden_owner")
    shop = Organizations.default_shop!()
    assert!(user.status == :active and user.email_verified, "fixture Owner eligibility")

    assert!(
      !Repo.exists?(
        from m in BusinessMembership,
          where: m.user_id == ^user.id and m.business_id == ^shop.business_id
      ),
      "existing public membership must not be overwritten"
    )

    {:ok, data} =
      Repo.transaction(fn ->
        member =
          Repo.insert!(%BusinessMembership{user_id: user.id, business_id: shop.business_id})

        Repo.insert!(%RoleAssignment{
          membership_id: member.id,
          business_id: shop.business_id,
          role: :business_owner
        })

        service =
          Repo.insert!(%Service{
            business_id: shop.business_id,
            name: marker(f),
            description: marker(f)
          })

        size =
          Repo.insert!(%VehicleSize{
            business_id: shop.business_id,
            name: marker(f),
            sort_order: 100
          })

        price =
          Repo.insert!(%ServicePrice{
            business_id: shop.business_id,
            shop_id: shop.id,
            service_id: service.id,
            vehicle_size_id: size.id,
            price_cents: 5000,
            duration_minutes: 60
          })

        %{rows: [[today]]} =
          Repo.query!("SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'America/Denver')::date", [],
            log: false
          )

        # The public booking journey needs an open date, including on Sunday CI runs.
        date = booking_fixture_date(today)

        %{
          "business_id" => shop.business_id,
          "shop_id" => shop.id,
          "shop_name" => shop.name,
          "service_id" => service.id,
          "service_name" => service.name,
          "vehicle_size_id" => size.id,
          "vehicle_size" => size.name,
          "price_id" => price.id,
          "date" => Date.to_iso8601(date)
        }
      end)

    # IDs only; no session/proof/identity credentials. The enclosing directory is private.
    File.write!(path(), Jason.encode!(data))
    File.chmod!(path(), 0o600)
  end

  def verify_booking(f) do
    guard!(f)
    data = path() |> File.read!() |> Jason.decode!()
    service = Repo.get!(Service, data["service_id"])
    assert!(service.description == marker(f), "unowned service")
    bookings = Repo.all(from a in Appointment, where: a.service_price_id == ^data["price_id"])
    assert!(length(bookings) == 1, "expected exactly one public booking")
    [a] = bookings

    {start, _} =
      SchedulerApi.Appointments.Availability.business_hours(Date.from_iso8601!(data["date"]))

    assert!(
      a.business_id == data["business_id"] and a.shop_id == data["shop_id"] and
        a.starts_at == start,
      "booking scope/time"
    )

    assert!(
      a.status == :pending and a.price_cents == 5000 and a.duration_minutes == 60,
      "server snapshots"
    )

    assert!(
      a.customer_first_name == "QA" and a.customer_last_name == "Booking" and
        a.vehicle_make == "QA" and a.vehicle_model == "Preview",
      "persisted customer/vehicle"
    )

    assert!(
      Repo.aggregate(from(j in JobAssignment, where: j.appointment_id == ^a.id), :count) == 0,
      "public booking must not invent staffing"
    )
  end

  def enable_mobile_requests(f) do
    guard!(f)
    data = path() |> File.read!() |> Jason.decode!()
    shop = Organizations.default_shop!()
    assert!(is_nil(shop.mobile_request_policy), "existing public mobile policy")
    assert!(data["shop_id"] == shop.id, "unexpected shop")
    Repo.update!(Ecto.Changeset.change(shop,
      mobile_request_policy: %{"prices" => [data["price_id"]], "US" => ["02108"]}))
  end

  def prepare_mobile_job(f) do
    guard!(f)
    [owner, detailer] = Enum.map(["owner", "active"], &user!(f, &1))
    business = Repo.get_by!(Business, slug: f["run_id"] <> "-a")
    shop = Repo.get_by!(SchedulerApi.Organizations.Shop, business_id: business.id, slug: "shop-1")
    price = Repo.one!(from p in ServicePrice, where: p.shop_id == ^shop.id, limit: 1)
    date = DateTime.utc_now() |> SchedulerApi.Appointments.Availability.local_datetime() |> NaiveDateTime.to_date()
    attrs = SchedulerApi.AppointmentsFixtures.booking_attrs(price, date)
    address = %{"country_code" => "US", "address_line1" => "42 Fictional Way", "city" => "Boston", "region" => "MA", "postal_code" => "02108"}
    unassigned = Repo.one!(from a in Appointment,
      where: a.shop_id == ^shop.id and a.starts_at == ^attrs.starts_at)
    # This disposable shop needs work dated today even after public booking hours.
    booking = Repo.insert!(struct!(Appointment, Map.merge(attrs, %{
      starts_at: DateTime.add(attrs.starts_at, 6 * 3600),
      business_id: business.id, shop_id: shop.id, price_cents: price.price_cents,
      duration_minutes: price.duration_minutes, status: :confirmed,
      destination_address: address, arrival_instructions: "Use the side gate."
    })), log: false)
    member = Repo.insert!(%BusinessMembership{user_id: detailer.id, business_id: business.id})
    Repo.insert!(%RoleAssignment{membership_id: member.id, business_id: business.id, shop_id: shop.id, role: :employee})
    employment = SchedulerApi.EmploymentFixtures.employment_fixture(%{}, business: business, user: detailer)
    {:ok, assignment} = SchedulerApi.Employment.assign_shop(employment, shop, %{starts_on: ~D[2026-01-01]})
    {:ok, session, credential} = SchedulerApi.Accounts.create_session(owner)
    {:ok, _} = SchedulerApi.Employment.WorkSchedules.create_shift(credential, assignment, %{
      starts_at: booking.starts_at, ends_at: DateTime.add(booking.starts_at, 28800)
    })
    {:ok, _} = SchedulerApi.Appointments.JobAssignments.add_member(credential, booking, assignment)
    {:ok, _} = SchedulerApi.Accounts.revoke_session(session, :logout)
    File.write!(path() <> ".work", Jason.encode!(%{
      business_id: business.id, appointment_id: booking.id, unassigned_id: unassigned.id
    }))
  end

  def prepare_shift(f, weekly? \\ false) do
    guard!(f)
    business = Repo.get_by!(Business, slug: f["run_id"] <> "-a")
    shops = Repo.all(from s in SchedulerApi.Organizations.Shop, where: s.business_id == ^business.id, order_by: s.id)
    [shop, _] = shops
    price = Repo.get_by!(ServicePrice, shop_id: shop.id)
    %{rows: [[today, tomorrow, start]]} = Repo.query!(
      "SELECT d, d + 1, ((d + 1) + time '09:00') AT TIME ZONE $1 FROM (SELECT (now() AT TIME ZONE $1)::date AS d) local_day",
      [shop.timezone], log: false)
    {tomorrow, start} =
      if weekly? && Date.day_of_week(tomorrow) == 7,
        do: {Date.add(tomorrow, 1), DateTime.add(start, 1, :day)},
        else: {tomorrow, start}

    start = start |> DateTime.add(if(weekly?, do: 7200, else: 0)) |> DateTime.truncate(:second)
    effective_on = if weekly?, do: Date.add(today, -14), else: today
    worker_name = if weekly?, do: "Weekly", else: "Schedule"

    {:ok, detailer} =
      SchedulerApi.Employment.create_employment(business, %{
        first_name: worker_name, last_name: "Fixture", classification: :detailer, starts_on: effective_on
      })

    [assignment | _] =
      for location <- shops do
        {:ok, item} = SchedulerApi.Employment.assign_shop(detailer, location, %{starts_on: effective_on})
        item
      end

    if weekly? do
      %{rows: [[previous]]} = Repo.query!(
        "SELECT (($1::date - 7) + time '11:00') AT TIME ZONE $2", [tomorrow, shop.timezone], log: false)
      owner = user!(f, "owner")
      {:ok, session, credential} = SchedulerApi.Accounts.create_session(owner)
      previous = DateTime.truncate(previous, :second)
      {:ok, _} = SchedulerApi.Employment.WorkSchedules.create_shift(credential, assignment, %{
        starts_at: previous, ends_at: DateTime.add(previous, 90 * 60)
      })
      {:ok, _} = SchedulerApi.Accounts.revoke_session(session, :logout)
    end

    # Seed the exact calendar scenario even when tomorrow is a public booking closure.
    booking = Repo.insert!(%Appointment{
      business_id: business.id, shop_id: shop.id, service_price_id: price.id,
      starts_at: start, duration_minutes: 60, price_cents: 5000,
      customer_first_name: "Schedule", customer_last_name: "Guest",
      customer_email: "schedule@example.invalid", customer_phone: "303-555-0100",
      vehicle_make: "Test", vehicle_model: "Vehicle"
    })

    suffix = if weekly?, do: ".ops-week", else: ".ops-shift"
    File.write!(System.fetch_env!("BFF_E2E_FIXTURE") <> suffix, Jason.encode!(%{
      business_id: business.id, shop_id: shop.id, appointment_id: booking.id,
      date: tomorrow, status: booking.status, starts_at: start,
      ends_at: DateTime.add(start, 90 * 60)
    }))
  end

  def cleanup_booking(f) do
    guard!(f)
    service = Repo.get_by(Service, description: marker(f))

    if service do
      user = user!(f, "golden_owner")
      shop = Organizations.default_shop!()

      assert!(
        service.business_id == shop.business_id and service.name == marker(f),
        "unowned cleanup service"
      )

      prices = Repo.all(from p in ServicePrice, where: p.service_id == ^service.id)
      assert!(length(prices) == 1 and hd(prices).shop_id == shop.id, "foreign catalog references")
      price = hd(prices)
      size = Repo.get!(VehicleSize, price.vehicle_size_id)

      assert!(
        size.name == marker(f) and size.business_id == shop.business_id,
        "unowned vehicle size"
      )

      assert!(
        !Repo.exists?(
          from p in ServicePrice, where: p.vehicle_size_id == ^size.id and p.id != ^price.id
        ),
        "foreign size reference"
      )

      member = Repo.get_by!(BusinessMembership, user_id: user.id, business_id: shop.business_id)
      grants = Repo.all(from r in RoleAssignment, where: r.membership_id == ^member.id)

      assert!(
        length(grants) == 1 and hd(grants).role == :business_owner and is_nil(hd(grants).shop_id),
        "unexpected fixture access"
      )

      Repo.transaction(fn ->
        Repo.delete_all(from r in SchedulerApi.Appointments.MobileRequests, where: r.service_price_id == ^price.id)
        if Map.drop(shop.mobile_request_policy || %{}, ["enabled"]) == %{"prices" => [price.id], "US" => ["02108"]} do
          Repo.update!(Ecto.Changeset.change(shop, mobile_request_policy: nil))
        end
        Repo.delete_all(from a in Appointment, where: a.service_price_id == ^price.id)
        Repo.delete!(price)
        Repo.delete!(service)
        Repo.delete!(size)
        Repo.delete!(hd(grants))
        Repo.delete!(member)
      end)
      |> case do
        {:ok, _} -> :ok
        _ -> raise "QA booking cleanup transaction failed"
      end
    end

    if File.exists?(path()), do: File.rm!(path())
  end

  def verify_crew(f, kind) do
    guard!(f)
    business = Repo.get_by!(Business, slug: f["run_id"] <> "-a")

    appointment =
      Repo.one!(
        from a in Appointment, where: a.business_id == ^business.id and a.status == :pending
      )

    jobs =
      Repo.all(
        from j in JobAssignment,
          where: j.appointment_id == ^appointment.id and j.status == :active
      )

    assert!(length(jobs) == 1 and hd(jobs).is_lead, "one remaining explicit lead")
    job = hd(jobs)
    employee = Repo.get!(SchedulerApi.Employment.EmploymentRecord, job.employment_id)
    shift = Repo.get!(SchedulerApi.Employment.WorkShift, job.work_shift_id)

    assert!(
      employee.first_name == "Fixture" and employee.last_name == "Detailer",
      "wrong remaining employee"
    )

    assert!(
      shift.status == :active and shift.business_id == job.business_id and
        shift.shop_id == job.shop_id and DateTime.compare(shift.starts_at, job.starts_at) != :gt and
        DateTime.compare(shift.ends_at, job.ends_at) != :lt,
      "individual covering shift"
    )

    actor = user!(f, kind)

    actions =
      Repo.all(
        from e in JobAssignmentAuditEvent,
          where:
            e.appointment_id == ^appointment.id and e.actor_user_id == ^actor.id and
              e.outcome == :applied,
          select: e.action
      )

    assert!(
      Enum.all?([:add_member, :remove_member, :designate_lead, :clear_lead], &(&1 in actions)),
      "durable crew mutation audits"
    )

    assert!(
      Repo.exists?(
        from j in JobAssignment,
          where: j.appointment_id == ^appointment.id and j.status == :unassigned
      ),
      "removed-member history"
    )
  end

  def verify_registration_plan(f) do
    guard!(f)
    owner = user!(f, "registration")
    business = Repo.get_by!(Business, slug: f["run_id"] <> "-registration")
    [shop] = Repo.all(from s in Organizations.Shop, where: s.business_id == ^business.id)
    [membership] = Repo.all(from m in BusinessMembership, where: m.business_id == ^business.id)
    [grant] = Repo.all(from r in RoleAssignment, where: r.business_id == ^business.id)

    assert!(
      owner.email_verified and owner.status == :active and membership.user_id == owner.id and
        membership.status == :active and grant.membership_id == membership.id and
        grant.role == :business_owner and grant.status == :active and is_nil(grant.shop_id),
      "only the verified registrant has access"
    )

    draft = Repo.get_by!(SchedulerApi.BusinessOnboarding.Draft, business_id: business.id)
    assert!(draft.state == "completed" and draft.revision == 8, "review and explicit save")
    [location, coast] = draft.proposal["locations"]
    [person] = draft.proposal["employees"]
    [service] = draft.proposal["services"]
    [category] = draft.proposal["catalog"]["vehicle_categories"]

    assert!(
      shop.name == "Initial shop" and shop.timezone == "America/New_York" and
        location["existing_shop_id"] == shop.id and
        location["shop_address"] == %{
          "address_line1" => "141 Fictional Drive",
          "city" => "Phoenix",
          "region" => "AZ",
          "postal_code" => "85004",
          "country_code" => "US"
        } and
        coast["shop_address"] == %{
          "address_line1" => "142 Fictional Drive",
          "city" => "Los Angeles",
          "region" => "CA",
          "postal_code" => "90001",
          "country_code" => "US"
        } and
        location["timezone"] == "America/Phoenix" and location["operating_model"] == "in_shop" and
        coast["name"] == "Coast studio" and coast["timezone"] == "America/Los_Angeles" and
        is_nil(coast["existing_shop_id"]) and coast["key"] != location["key"],
      "one operational New York shop, independent proposed addresses and timezones"
    )

    assert!(
      person["name"] == "River Sample" and person["classification"] == "detailer" and
        person["location_keys"] == [location["key"]] and person["access_roles"] == [],
      "proposed team only"
    )

    assert!(
      service["name"] == "Interior reset" and service["duration_minutes"] == 90 and
        service["location_keys"] == [location["key"]] and category["name"] == "Sedan" and
        service["prices"] == [%{"category_key" => category["key"], "price_cents" => 14550}] and
        draft.proposal["branding"]["preset"] == "modern",
      "exact draft pricing, duration and branding"
    )

    revisions =
      Repo.all(
        from e in "business_onboarding_events",
          where: e.draft_id == ^draft.id,
          order_by: e.revision,
          select: {e.revision, e.actor_user_id}
      )

    assert!(revisions == Enum.map(0..8, &{&1, owner.id}), "one event per Owner revision")

    for schema <- [Service, ServicePrice, VehicleSize, SchedulerApi.Employment.EmploymentRecord, Appointment] do
      assert!(
        not Repo.exists?(from row in schema, where: row.business_id == ^business.id),
        "review must not apply operational records"
      )
    end
  end

  def onboarding_snapshot(f) do
    guard!(f)
    business = Repo.get_by!(Business, slug: f["run_id"] <> "-b")

    for table <-
          ~w(businesses shops services service_prices business_memberships role_assignments employments work_shifts appointments) do
      column = if table == "businesses", do: "id", else: "business_id"

      %{rows: rows} =
        Repo.query!(
          "SELECT to_jsonb(t) FROM " <> table <> " t WHERE " <> column <> "=$1 ORDER BY id",
          [business.id],
          log: false
        )

      {table, rows}
    end
  end

  def verify_onboarding(f, baseline) do
    guard!(f)

    assert!(
      File.read!(baseline) == :erlang.term_to_binary(onboarding_snapshot(f)),
      "draft edits altered live business data"
    )

    business = Repo.get_by!(Business, slug: f["run_id"] <> "-b")
    draft = Repo.get_by!(SchedulerApi.BusinessOnboarding.Draft, business_id: business.id)
    assert!(draft.state == "completed" and draft.revision == 7, "completed saved draft/revisions")

    events =
      Repo.all(
        from e in "business_onboarding_events",
          where: e.draft_id == ^draft.id,
          select: %{revision: e.revision, to_state: e.to_state, actor: e.actor_user_id}
      )

    assert!(
      Enum.sort(Enum.map(events, & &1.revision)) == Enum.to_list(0..7),
      "one audit per persisted revision"
    )

    assert!(
      Enum.all?(events, &(&1.actor == user!(f, "multi_owner").id)),
      "approval actor identity"
    )

    assert!(
      draft.proposal["employees"] == [] and length(draft.proposal["locations"]) == 1 and
        length(draft.proposal["services"]) == 1,
      "saved skip and proposals"
    )

    File.rm!(baseline)
  end
end
