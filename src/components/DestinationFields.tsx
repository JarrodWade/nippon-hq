import { countries } from "@/lib/countries";
import { destination, type Destination, type Mode } from "@/lib/destination";
import { FormRow } from "./FormBits";

const labels = new Intl.DisplayNames("en", { type: "region" });
const choices = countries.map(code => ({ code, label: labels.of(code) || code }));
choices.push(...choices.splice(3).sort((a,b) => a.label.localeCompare(b.label, "en")));
const field = "min-h-11 min-w-0 max-w-full flex-1 bg-transparent text-base text-[var(--ink)]";

export function DestinationFields({ value, onChange }: { value: Destination; onChange: (next: Destination) => void }) {
  return <>
    <FormRow label="Destination" htmlFor="trip-country">
      <select id="trip-country" className={field} value={value.destinationCountry}
        onChange={e => onChange(destination({ destinationCountry: e.target.value }))}>
        {choices.map(({ code, label }) => <option value={code} key={code}>{label}</option>)}
      </select>
    </FormRow>
    <FormRow label="Travel" htmlFor="trip-mode">
      <select id="trip-mode" className={field} value={value.transportMode}
        onChange={e => onChange({ ...value, transportMode: e.target.value as Mode })}>
        <option value="transit">Public transit</option><option value="driving">Driving</option><option value="walking">Walking</option>
      </select>
    </FormRow>
    <FormRow label="Currency" htmlFor="trip-currency">
      <select id="trip-currency" className={field} value={value.currency ?? ""}
        onChange={e => onChange({ ...value, currency: (e.target.value || null) as Destination["currency"] })}>
        <option value="">Expenses off</option><option value="JPY">JPY · Yen</option><option value="USD">USD · US dollars</option>
      </select>
    </FormRow>
  </>;
}
