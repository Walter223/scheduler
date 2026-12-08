defmodule SchedulerApi.QAE2EGuardTest do
  use SchedulerApi.DataCase, async: true
  Code.require_file("../../scripts/qa_e2e.exs", __DIR__)

  test "QA commands refuse ordinary test databases and malformed ownership before any mutation" do
    fixture = %{
      "run_id" => "magnum-bff-e2e-" <> String.duplicate("a", 32),
      "issuer" =>
        "http://auth.magnum.test:8080/realms/magnum-bff-e2e-" <> String.duplicate("a", 32)
    }

    assert SchedulerApi.Repo.config()[:database] != "scheduler_api_test_auth_e2e"

    for operation <- [
          fn -> SchedulerApi.QAE2E.prepare_booking(fixture) end,
          fn -> SchedulerApi.QAE2E.verify_booking(fixture) end,
          fn -> SchedulerApi.QAE2E.cleanup_booking(fixture) end,
          fn -> SchedulerApi.QAE2E.verify_crew(fixture, "owner") end,
          fn -> SchedulerApi.QAE2E.onboarding_snapshot(fixture) end,
          fn -> SchedulerApi.QAE2E.verify_onboarding(fixture, "/nonexistent") end
        ] do
      assert_raise RuntimeError, ~r/owned auth test run/, operation
    end

    assert_raise RuntimeError, fn -> SchedulerApi.QAE2E.guard!(%{}) end
  end
end
