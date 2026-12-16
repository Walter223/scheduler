defmodule SchedulerApi.Repo.Migrations.AddStructuredHomeAddressToEmployments do
  use Ecto.Migration

  def change do
    alter table(:employments) do
      add :home_address_details, :map
    end

    create constraint(:employments, :home_address_details_object,
             check:
               "home_address_details IS NULL OR jsonb_typeof(home_address_details) = 'object'"
           )
  end
end
