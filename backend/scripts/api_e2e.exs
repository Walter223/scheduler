# Direct HTTP test fixtures only. Reuses the anonymous runner's owned catalog lease.
defmodule SchedulerApi.APIE2E do
  import Ecto.Query
  alias SchedulerApi.{Repo, Accounts}
  alias SchedulerApi.Accounts.{User, WebSession}
  alias SchedulerApi.Organizations.{Business, Shop, BusinessMembership, RoleAssignment}

  def guard!(run_id) do
    unless Mix.env() == :test and Repo.config()[:database] == "scheduler_api_test_e2e" and
             match?({:ok, _}, Ecto.UUID.cast(run_id)),
           do: raise("API fixtures require owned test database")

    name = "magnum_e2e_" <> String.replace(run_id, "-", "")

    %{rows: [[comment]]} =
      Repo.query!(
        "SELECT obj_description(oid,'pg_class') FROM pg_class WHERE relkind='S' AND relname=$1",
        [name],
        log: false
      )

    unless Jason.decode!(comment)["owner"] == run_id, do: raise("API fixture lease mismatch")
  end

  def prepare(run_id, key, role) do
    guard!(run_id)

    unless match?({:ok, _}, Ecto.UUID.cast(key)) and
             role in ~w(business_owner business_manager pending),
           do: raise("Invalid API fixture")

    {:ok, result} =
      Repo.transaction(fn ->
        attrs = %{issuer: issuer(run_id), subject: key, email: key <> "@example.invalid"}

        user =
          if role == "pending",
            do: SchedulerApi.AccountsFixtures.user_fixture(attrs),
            else: SchedulerApi.AccountsFixtures.active_user_fixture(attrs)

        shops =
          for suffix <- ["a", "other"] do
            business =
              Repo.insert!(%Business{
                name: "API fixture " <> suffix,
                slug: "qa-api-#{key}-#{suffix}"
              })

            Repo.insert!(%Shop{
              business_id: business.id,
              name: "API shop",
              slug: "main",
              timezone: "America/Denver"
            })
          end

        [shop, other] = shops

        if role == "business_manager" do
          target =
            SchedulerApi.AccountsFixtures.active_user_fixture(%{
              issuer: issuer(run_id),
              subject: key <> ":target",
              email: "target-" <> key <> "@example.invalid"
            })

          SchedulerApi.AdminAccessFixtures.grant_fixture(target, shop, :employee)
        end

        if role != "pending",
          do:
            SchedulerApi.AdminAccessFixtures.grant_fixture(
              user,
              shop,
              if(role == "business_owner", do: :business_owner, else: :business_manager)
            )

        token =
          if role != "pending",
            do: elem(SchedulerApi.AdminAccessFixtures.session_fixture(user), 1)

        binding =
          SchedulerApi.Authentication.Credential.generate()
          |> SchedulerApi.Authentication.Credential.reveal()

        {:ok, {:onboarding, proof}} =
          SchedulerApi.Provisioning.Onboarding.issue_after_oidc(user, binding)

        %{
          key: key,
          business_id: shop.business_id,
          shop_id: shop.id,
          other_business_id: other.business_id,
          token: token,
          proof: SchedulerApi.Authentication.Credential.reveal(proof),
          binding: binding
        }
      end)

    result
  end

  def control(run_id, key, action) do
    guard!(run_id)
    user = Repo.get_by!(User, keycloak_issuer: issuer(run_id), keycloak_subject: key)

    case action do
      "suspend" ->
        {:ok, _} = Accounts.set_user_status(user, :suspended)

      "restore" ->
        {:ok, _} = Accounts.set_user_status(user, :active)

      "expire_proof" ->
        Repo.update_all(
          from(p in SchedulerApi.Provisioning.Onboarding.Proof, where: p.user_id == ^user.id),
          set: [inserted_at: ~U[2019-12-31 23:50:00Z], expires_at: ~U[2020-01-01 00:00:00Z]]
        )

      _ ->
        raise "Unsupported API fixture control"
    end

    %{ok: true}
  end

  def verify_signup(run_id, key) do
    guard!(run_id)
    user = Repo.get_by!(User, keycloak_issuer: issuer(run_id), keycloak_subject: key)

    [audit] =
      Repo.all(
        from a in SchedulerApi.Authorization.AuditEvent,
          where: a.target_user_id == ^user.id and a.source == :self_service_signup
      )

    business = Repo.get!(Business, audit.business_id)
    true = business.slug == "qa-api-#{key}-created"
    true = Repo.aggregate(from(s in Shop, where: s.business_id == ^business.id), :count) == 1

    member =
      Repo.get_by!(BusinessMembership,
        user_id: user.id,
        business_id: business.id,
        status: :active
      )

    [grant] = Repo.all(from g in RoleAssignment, where: g.membership_id == ^member.id)
    true = grant.role == :business_owner and grant.status == :active and is_nil(grant.shop_id)
    true = Repo.get!(User, user.id).status == :active
    %{verified: true}
  end

  def cleanup(run_id, key \\ nil) do
    guard!(run_id)
    users = Repo.all(from u in User, where: u.keycloak_issuer == ^issuer(run_id))

    users =
      if key,
        do: Enum.filter(users, &(&1.keycloak_subject in [key, key <> ":target"])),
        else: users

    Repo.transaction(fn ->
      for user <- users do
        [key | suffix] = String.split(user.keycloak_subject, ":")
        true = suffix in [[], ["target"]]
        true = match?({:ok, _}, Ecto.UUID.cast(key))

        businesses =
          Repo.all(
            from b in Business,
              where: b.slug in ^Enum.map(~w(a other created), &("qa-api-#{key}-" <> &1)),
              select: b.id
          )

        drafts =
          Repo.all(
            from d in SchedulerApi.BusinessOnboarding.Draft,
              where: d.business_id in ^businesses,
              select: d.id
          )

        Repo.delete_all(from r in "business_onboarding_receipts", where: r.draft_id in ^drafts)
        Repo.delete_all(from e in "business_onboarding_events", where: e.draft_id in ^drafts)
        Repo.delete_all(from d in SchedulerApi.BusinessOnboarding.Draft, where: d.id in ^drafts)

        Repo.delete_all(
          from p in SchedulerApi.Provisioning.Onboarding.Proof, where: p.user_id == ^user.id
        )

        Repo.delete_all(
          from i in SchedulerApi.Provisioning.Intent,
            where: i.owner_id == ^user.id and i.business_id in ^businesses
        )

        Repo.delete_all(
          from a in SchedulerApi.Authorization.AuditEvent, where: a.business_id in ^businesses
        )

        Repo.delete_all(from r in RoleAssignment, where: r.business_id in ^businesses)
        Repo.delete_all(from m in BusinessMembership, where: m.business_id in ^businesses)
        Repo.delete_all(from s in Shop, where: s.business_id in ^businesses)
        Repo.delete_all(from b in Business, where: b.id in ^businesses)
        Repo.delete_all(from s in WebSession, where: s.user_id == ^user.id)

        for kind <- ~w(proof creation) do
          hash = :crypto.hash(:sha256, kind <> ":" <> to_string(user.id))
          Repo.delete_all(from l in "signup_limits", where: l.key == ^hash)
        end

        Repo.delete!(user)
      end

      # This exclusive test server owns its loopback signup budget.
      for ip <- if(is_nil(key), do: ~w(127.0.0.1 ::1), else: []) do
        hash = :crypto.hash(:sha256, "ip:" <> ip)
        Repo.delete_all(from l in "signup_limits", where: l.key == ^hash)
      end
    end)

    %{cleaned: true}
  end

  defp issuer(run_id), do: "https://qa-api.magnum.invalid/" <> run_id
end
