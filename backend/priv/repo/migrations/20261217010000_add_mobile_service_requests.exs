defmodule SchedulerApi.Repo.Migrations.AddMobileServiceRequests do
  use Ecto.Migration

  def change do
    alter table(:shops) do
      add :mobile_request_policy, :map
    end

    create table(:mobile_service_requests) do
      add :business_id, :bigint, null: false
      add :shop_id, :bigint, null: false
      add :service_price_id, :bigint, null: false
      add :customer_first_name, :string, null: false
      add :customer_last_name, :string, null: false
      add :customer_email, :string, null: false
      add :customer_phone, :string, null: false
      add :vehicle_make, :string, null: false
      add :vehicle_model, :string, null: false
      add :destination_address, :map, null: false
      add :arrival_instructions, :text
      timestamps(type: :utc_datetime)
    end

    create index(:mobile_service_requests, [:business_id, :shop_id, :id])
    create index(:mobile_service_requests, [:service_price_id])

    execute(
      "ALTER TABLE mobile_service_requests ADD CONSTRAINT mobile_request_price_scope FOREIGN KEY (service_price_id, business_id, shop_id) REFERENCES service_prices(id, business_id, shop_id) ON DELETE RESTRICT",
      "ALTER TABLE mobile_service_requests DROP CONSTRAINT mobile_request_price_scope"
    )
  end
end
