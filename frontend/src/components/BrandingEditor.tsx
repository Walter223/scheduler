import { useId, useState } from 'react'
import type { CSSProperties } from 'react'

export type BrandingDraft = Record<string,string>
const colors = [
  ['primary_color', 'Primary color', '#173348'],
  ['secondary_color', 'Secondary color', '#eff4f8'],
  ['accent_color', 'Accent color', '#755230'],
]
const hex = /^#[0-9a-f]{6}$/i
function foreground(color: string) {
  const [r,g,b] = [1,3,5].map(i => parseInt(color.slice(i,i+2), 16) / 255)
    .map(n => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4)
  return .2126 * r + .7152 * g + .0722 * b > .179 ? '#000' : '#fff'
}
export function BrandingPreview({value}: {value: BrandingDraft}) {
  const [mobile,setMobile] = useState(false)
  const [primary, secondary, accent] = colors.map(([key,,fallback]) => hex.test(value[key]) ? value[key] : fallback)
  const style = {
    '--preview-primary': primary, '--preview-secondary': secondary, '--preview-accent': accent,
    '--on-primary': foreground(primary), '--on-secondary': foreground(secondary),
  } as CSSProperties
  return <section aria-label="Unpublished website preview">
    <div className="setup-sheet-header">
      <h4>Website preview · Unpublished</h4>
      <button className="admin-button admin-button--sm" onClick={() => setMobile(!mobile)}>Preview {mobile ? 'desktop' : 'mobile'}</button>
    </div>
    <div className={`branding-preview ${value.preset || 'modern'} ${mobile ? 'phone' : ''}`} style={style}>
      <header><h2>{value.display_name || 'Your business'}</h2>{value.tagline && <p>{value.tagline}</p>}</header>
      {value.description && <p>{value.description}</p>}
      <div className="branding-samples">{['Sample exterior care','Sample interior care'].map(name =>
        <article key={name}><h3>{name}</h3><p>No real prices or availability.</p></article>)}</div>
      <footer>{value.contact_email} {value.contact_phone}</footer>
    </div>
  </section>
}

export default function BrandingEditor({value, disabled, onChange, showErrors}: {
  value: BrandingDraft; disabled: boolean; onChange: (v: BrandingDraft) => void; showErrors?: boolean
}) {
  const id = useId()
  function change(key: string, text: string) {
    const next = {...value}
    if (text) next[key] = text
    else delete next[key]
    onChange(next)
  }
  function field(key: string, label: string, max: number, swatch?: string) {
    const text = value[key] || ''
    const optional = key === 'tagline' || key === 'description'
    let error = ''
    if (!optional && !text.trim()) error = 'Required to continue.'
    else if (swatch && !hex.test(text)) error = 'Choose a color or enter a code like #173348.'
    else if (key === 'contact_email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(text)) error = 'Enter a complete email address.'
    else if (key === 'contact_phone' && (!/^\+?[0-9 ()-]+$/.test(text) || !/^\d{7,15}$/.test(text.replace(/\D/g,'')))) error = 'Enter a phone number with 7 to 15 digits.'
    const invalid = showErrors && !!error
    return <div key={key}>
      <label htmlFor={id + key}>{label}</label>
      <div className="brand-input">
        {swatch && <input type="color" aria-label={`Choose ${label.toLowerCase()}`} value={hex.test(text) ? text : swatch} onChange={e => change(key, e.target.value)} />}
        <input id={id + key} inputMode={key === 'contact_email' ? 'email' : key === 'contact_phone' ? 'tel' : 'text'}
          maxLength={max} value={text} placeholder={swatch} aria-invalid={!!invalid}
          aria-describedby={invalid ? id + key + '-error' : undefined} onChange={e => change(key, e.target.value)} />
      </div>
      {invalid && <small className="field-error" id={id + key + '-error'}>{error}</small>}
    </div>
  }
  return <>
    <fieldset className="setup-brand" disabled={disabled}>
      <legend>How should your business look?</legend>
      <p>Choose the name, contact information and style for your website preview. Nothing goes online.</p>
      <div className="setup-grid">
        {field('display_name','Business display name',255)}
        <div><label htmlFor={id + 'preset'}>Website style preset</label>
          <select id={id + 'preset'} value={value.preset || ''} aria-invalid={!!showErrors && !value.preset}
            aria-describedby={showErrors && !value.preset ? id + 'style-error' : undefined} onChange={e => change('preset', e.target.value)}>
            <option value="">Choose a style</option><option value="modern">Modern</option>
            <option value="premium">Premium</option><option value="minimal">Minimal</option>
          </select>
          {showErrors && !value.preset && <small className="field-error" id={id + 'style-error'}>Choose a style to continue.</small>}
        </div>
        {field('contact_email','Public contact email',254)}
        {field('contact_phone','Public contact phone',40)}
      </div>
      <div className="setup-sheet-header"><h4>Brand colors</h4>
        <button className="admin-button admin-button--sm" onClick={() => onChange({
          ...Object.fromEntries(colors.map(([key,,color]) => [key, color])), ...value,
        })} disabled={colors.every(([key]) => value[key])}>Use suggested colors for blanks</button>
      </div>
      <div className="setup-grid brand-colors">{colors.map(([key,label,color]) => field(key,label,7,color))}</div>
      <details>
        <summary>Tagline and description (optional)</summary>
        {field('tagline','Tagline (optional)',200)}
        {field('description','Description (optional)',2000)}
      </details>
    </fieldset>
    <BrandingPreview value={value}/>
  </>
}
