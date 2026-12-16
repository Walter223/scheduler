# This file is responsible for configuring your application
# and its dependencies with the aid of the Config module.
#
# This configuration file is loaded before any dependency and
# is restricted to this project.

# General application configuration
import Config

config :scheduler_api,
  ecto_repos: [SchedulerApi.Repo],
  generators: [timestamp_type: :utc_datetime]

config :scheduler_api, SchedulerApi.Accounts,
  idle_timeout_seconds: 30 * 60,
  absolute_lifetime_seconds: 8 * 60 * 60

# Configure the endpoint
config :scheduler_api, SchedulerApiWeb.Endpoint,
  url: [host: "localhost"],
  adapter: Bandit.PhoenixAdapter,
  render_errors: [
    formats: [json: SchedulerApiWeb.ErrorJSON],
    layout: false
  ],
  pubsub_server: SchedulerApi.PubSub,
  live_view: [signing_salt: "rTT9Xc1z"]

# Configure the mailer
#
# By default it uses the "Local" adapter which stores the emails
# locally. You can see the emails in your browser, at "/dev/mailbox".
#
# For production it's recommended to configure a different adapter
# at the `config/runtime.exs`.
config :scheduler_api, SchedulerApi.Mailer, adapter: Swoosh.Adapters.Local

# Configure Elixir's Logger
config :logger, :default_formatter,
  format: "$time $metadata[$level] $message\n",
  metadata: [:request_id]

# Use Jason for JSON parsing in Phoenix
config :phoenix, :json_library, Jason

config :phoenix, :filter_parameters, [
  "address",
  "arrival_instructions",
  "password",
  "secret",
  "token",
  "code",
  "state",
  "nonce",
  "verifier",
  "cookie",
  "authorization"
]

# Import environment specific config. This must remain at the bottom
# of this file so it overrides the configuration defined above.
import_config "#{config_env()}.exs"
