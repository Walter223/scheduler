Code.require_file("../scripts/qa_e2e.exs", __DIR__)

defmodule SchedulerApi.QAE2EFixtureTest do
  use ExUnit.Case, async: true

  test "a Sunday run books on Monday and other runs keep their two-week date" do
    assert SchedulerApi.QAE2E.booking_fixture_date(~D[2026-12-13]) == ~D[2026-12-28]
    assert SchedulerApi.QAE2E.booking_fixture_date(~D[2026-12-12]) == ~D[2026-12-26]
  end
end
