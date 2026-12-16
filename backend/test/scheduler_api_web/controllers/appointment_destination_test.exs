defmodule SchedulerApiWeb.AppointmentDestinationTest do
  use SchedulerApiWeb.ConnCase, async: false
  import Ecto.Query
  import SchedulerApi.AccountsFixtures
  import SchedulerApi.AdminAccessFixtures
  import SchedulerApi.AppointmentsFixtures
  import SchedulerApi.EmploymentFixtures
  import SchedulerApi.JobAssignmentFixtures
  import SchedulerApi.ShopsFixtures
  alias SchedulerApi.{Appointments, Employment, Repo}
  alias SchedulerApi.Appointments.{Appointment, JobAssignment, JobAssignments}
  alias SchedulerApiWeb.BrowserSession

  @address %{
    "country_code" => "US",
    "address_line1" => "42 Fictional Way",
    "address_line2" => "Unit 2",
    "city" => "Boston",
    "region" => "MA",
    "postal_code" => "02108"
  }
  @instructions "Use the side gate."

  test "a fictional mobile snapshot is private to the appointment's managers and active crew" do
    c = job_fixture(destination: {@address, "  " <> @instructions <> " "})
    path = "/api/admin/businesses/#{c.business.id}/appointments/#{c.booking.id}/destination"
    detailer = session(c.detailer)

    assert Repo.get!(Appointment, c.booking.id).destination_address == @address
    assert Repo.get!(Appointment, c.booking.id).arrival_instructions == @instructions
    assert json_response(get(build_conn(), path), 401)
    assert json_response(get(detailer, path), 403) == %{"error" => "forbidden"}

    shop_manager = active_user_fixture()
    grant_fixture(shop_manager, c.shop, :shop_manager)
    owner = session(c.owner)

    assert {:ok, job} = JobAssignments.add_member(c.credential, c.booking, c.assignment)

    expected = %{
      "data" => %{"destination_address" => @address, "arrival_instructions" => @instructions}
    }

    for conn <- [owner, session(shop_manager), detailer] do
      response = get(conn, path)
      assert get_resp_header(response, "cache-control") == ["no-store"]
      assert json_response(response, 200) == expected
    end

    coworker = active_user_fixture()
    grant_fixture(coworker, c.shop, :employee)
    employment = employment_fixture(%{}, business: c.business, user: coworker)
    assert {:ok, _} = Employment.assign_shop(employment, c.shop, %{starts_on: ~D[2026-01-01]})
    assert json_response(get(session(coworker), path), 403)

    business_manager = active_user_fixture()
    grant_fixture(business_manager, c.shop, :business_manager)
    assert json_response(get(session(business_manager), path), 403)

    other_shop = shop_fixture(%{business_id: c.business.id})
    other_manager = active_user_fixture()
    grant_fixture(other_manager, other_shop, :shop_manager)
    assert json_response(get(session(other_manager), path), 403)

    foreign = other_business_price_fixture()
    foreign_owner = active_user_fixture()
    grant_fixture(foreign_owner, foreign.shop, :business_owner)

    foreign_path =
      "/api/admin/businesses/#{foreign.shop.business_id}/appointments/#{c.booking.id}/destination"

    assert json_response(get(session(foreign_owner), path), 403)
    assert json_response(get(session(foreign_owner), foreign_path), 403)

    public_work = get(detailer, "/api/admin/businesses/#{c.business.id}/me/work")
    assert json_response(public_work, 200)
    refute public_work.resp_body =~ "Fictional Way"
    agenda = get(owner, "/api/admin/businesses/#{c.business.id}/shops/#{c.shop.id}/appointments")
    assert json_response(agenda, 200)
    refute agenda.resp_body =~ "Fictional Way"

    assert {:ok, _} =
             JobAssignments.remove_member(c.credential, c.booking, %JobAssignment{id: job.id})

    assert json_response(get(detailer, path), 403) == %{"error" => "forbidden"}
    assert json_response(get(owner, path), 200) == expected
  end

  test "capture rejects malformed addresses or instructions and still uses slot validation" do
    %{shop: shop, price: price} = other_business_price_fixture()
    attrs = booking_attrs(price)

    for invalid <- [
          nil,
          "raw address",
          Map.delete(@address, "postal_code"),
          Map.put(@address, "place_id", "bad")
        ] do
      assert {:error, %Ecto.Changeset{errors: errors}} =
               Appointments.create_mobile_appointment(shop, attrs, invalid)

      assert Keyword.has_key?(errors, :destination_address)
    end

    assert {:error, %Ecto.Changeset{errors: errors}} =
             Appointments.create_mobile_appointment(
               shop,
               attrs,
               @address,
               String.duplicate("a", 501)
             )

    assert Keyword.has_key?(errors, :arrival_instructions)
    assert {:ok, appointment} = Appointments.create_mobile_appointment(shop, attrs, @address, " ")
    assert is_nil(appointment.arrival_instructions)

    assert {:error, %Ecto.Changeset{errors: errors}} =
             Appointments.create_mobile_appointment(shop, attrs, @address)

    assert Keyword.has_key?(errors, :starts_at)
    assert Repo.aggregate(from(a in Appointment, where: a.shop_id == ^shop.id), :count) == 1
  end

  test "authorized details for an in-shop appointment contain null destination fields" do
    c = job_fixture()
    path = "/api/admin/businesses/#{c.business.id}/appointments/#{c.booking.id}/destination"

    assert json_response(get(session(c.owner), path), 200) ==
             %{"data" => %{"destination_address" => nil, "arrival_instructions" => nil}}
  end

  defp session(user) do
    {_session, token} = session_fixture(user)
    put_req_cookie(build_conn(), BrowserSession.session_name(), token)
  end
end
