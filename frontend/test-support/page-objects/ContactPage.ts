import type { Locator, Page } from '@playwright/test'

type Selection = { service_id: number; vehicle_size_id: number; date: string }

export class ContactPage {
  readonly page: Page
  readonly dateInput: Locator
  readonly submitButton: Locator
  readonly selectedTimes: Locator
  readonly alert: Locator
  readonly confirmationHeading: Locator
  readonly confirmation: Locator
  readonly bookAnotherButton: Locator

  constructor(page: Page) {
    this.page = page
    this.dateInput = page.getByLabel('Choose a Date')
    this.submitButton = page.getByRole('button', { name: 'Book Appointment', exact: true })
    this.selectedTimes = page.getByRole('button', { pressed: true })
    this.alert = page.getByRole('alert')
    this.confirmationHeading = page.getByRole('heading', { name: "You're On The Schedule", exact: true })
    this.confirmation = page.getByRole('main')
    this.bookAnotherButton = page.getByRole('button', { name: 'Book Another Detail', exact: true })
  }

  get mobileService() { return this.page.getByRole('radio', { name: 'Come to me' }) }
  get sendMobileRequest() { return this.page.getByRole('button', { name: 'Send mobile request' }) }
  get mobileRequestReceived() { return this.page.getByRole('heading', { name: 'Mobile request received' }) }
  get mobileCity() { return this.page.getByLabel('City or town') }
  get mobileRegion() { return this.page.getByLabel('State or territory') }
  get mobileZip() { return this.page.getByLabel('ZIP code') }
  get arrivalInstructions() { return this.page.getByLabel('Arrival instructions (optional)') }

  /** Locate a checkout field by its exact label. */
  field(label: string) { return this.page.getByLabel(label, { exact: true }) }

  /** Locate visible checkout label text for accessibility checks. */
  fieldLabel(label: string) { return this.page.getByText(label, { exact: true }) }

  // Stable field/error IDs are part of the aria-describedby relationship tested
  // by validation specs. These are source-defined IDs, not generated selectors.
  /** Locate the validation message associated with the supplied field ID. */
  fieldError(fieldId: string) { return this.page.locator(`[id="${fieldId}-error"]`) }

  /** Locate a slot using its displayed shop-local time. */
  timeSlot(time: string) { return this.page.getByRole('button', { name: time, exact: true }) }

  /** Locate a checkout service heading by its exact name. */
  serviceHeading(name: string) { return this.page.getByRole('heading', { name, exact: true }) }

  /** Locate exact text in the current checkout summary. */
  summaryText(text: string) { return this.page.getByText(text, { exact: true }) }

  /** Locate confirmation text in the page’s main region. */
  confirmationText(text: string, exact = true) { return this.confirmation.getByText(text, { exact }) }

  /** Open the selected service and vehicle, then choose the fixture date and 9 AM slot. */
  async openBooking(selection: Selection) {
    await this.page.goto(`/contact?service=${selection.service_id}&size=${selection.vehicle_size_id}`)
    await this.dateInput.fill(selection.date)
    await this.timeSlot('9:00 AM').click()
  }

  /** Fill checkout fields using labels as keys. */
  async fillCustomer(fields: Record<string, string>) {
    for (const [label, value] of Object.entries(fields)) {
      await this.field(label).fill(value)
    }
  }
}
