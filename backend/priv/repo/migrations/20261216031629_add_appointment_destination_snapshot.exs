defmodule SchedulerApi.Repo.Migrations.AddAppointmentDestinationSnapshot do
  use Ecto.Migration

  def change do
    alter table(:appointments) do
      add :destination_address, :map
      add :arrival_instructions, :text
    end

    create constraint(:appointments, :appointments_destination_valid,
             check: """
             (destination_address IS NULL AND arrival_instructions IS NULL)
             OR (destination_address IS NOT NULL AND jsonb_typeof(destination_address) = 'object'
                 AND (arrival_instructions IS NULL OR char_length(arrival_instructions) BETWEEN 1 AND 500))
             """
           )
  end
end
