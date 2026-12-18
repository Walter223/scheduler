defmodule SchedulerApi.Repo.Migrations.AddMobileServiceRequestDecisions do
  use Ecto.Migration

  def change do
    alter table(:mobile_service_requests) do
      add :status, :string, null: false, default: "pending"
      add :appointment_id, :bigint
      add :decided_by_user_id, references(:users, on_delete: :restrict)
      add :decided_at, :utc_datetime
    end

    create unique_index(:mobile_service_requests, [:appointment_id])
    create index(:mobile_service_requests, [:decided_by_user_id])

    create constraint(:mobile_service_requests, :mobile_request_decision_valid,
             check: """
             (status = 'pending' AND appointment_id IS NULL AND decided_by_user_id IS NULL AND decided_at IS NULL)
             OR (status = 'confirmed' AND appointment_id IS NOT NULL AND decided_by_user_id IS NOT NULL AND decided_at IS NOT NULL)
             OR (status = 'declined' AND appointment_id IS NULL AND decided_by_user_id IS NOT NULL AND decided_at IS NOT NULL)
             """
           )

    execute(
      "ALTER TABLE mobile_service_requests ADD CONSTRAINT mobile_request_appointment_scope FOREIGN KEY (appointment_id, business_id, shop_id) REFERENCES appointments(id, business_id, shop_id) ON DELETE RESTRICT",
      "ALTER TABLE mobile_service_requests DROP CONSTRAINT mobile_request_appointment_scope"
    )
  end
end
