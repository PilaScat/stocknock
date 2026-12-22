import { countryName } from "../../i18n/index.js";
import { MAX_NAME } from "../../orders/model.js";
import { REGIONS, STORE_IDS, type StoreId } from "../../store/regions.js";
import { Check, Field, inputClass } from "../components.js";
import { textOf } from "../http.js";
import type { View } from "../view.js";

export interface OrderFormValues {
  name: string;
  store: StoreId;
  vat: boolean;
  country: string | null;
}

export function readOrderForm(form: FormData, store: StoreId): Omit<OrderFormValues, "store"> {
  const { taxCountries } = REGIONS[store];
  const country = taxCountries.length === 1 ? (taxCountries[0] ?? null) : textOf(form, "country") || null;
  const hasRate = taxCountries.length > 0;
  return { name: textOf(form, "name"), vat: hasRate && textOf(form, "vat") === "1", country: hasRate ? country : null };
}

export function OrderFields({ values, storeIsFixed, view }: { values: OrderFormValues; storeIsFixed: boolean; view: View }) {
  const { form } = view.copy.ui;
  const countries = REGIONS.eu.taxCountries
    .map((code) => ({ code, name: countryName(code, view.locale) }))
    .sort((a, b) => a.name.localeCompare(b.name, view.locale));
  const hasCountries = !storeIsFixed || values.store === "eu";
  const hasVat = !storeIsFixed || REGIONS[values.store].taxCountries.length > 0;
  return (
    <>
      <Field id="name" label={form.name}>
        <input id="name" name="name" value={values.name} required maxlength={MAX_NAME} autocomplete="off" class={inputClass} />
      </Field>
      <Field id="store" label={form.store} hint={storeIsFixed ? form.storeFixed : undefined}>
        <select id="store" name="store" disabled={storeIsFixed} class={inputClass} data-store-select>
          {STORE_IDS.map((store) => (
            <option value={store} selected={store === values.store} data-countries={String(REGIONS[store].taxCountries.length)}>
              {view.copy.stores[store]}
            </option>
          ))}
        </select>
      </Field>
      {hasCountries ? (
        <div data-needs-countries="2">
          <Field id="country" label={form.country} hint={form.countryHint}>
            <select id="country" name="country" class={inputClass}>
              <option value="">{form.chooseCountry}</option>
              {countries.map(({ code, name }) => (
                <option value={code} selected={code === values.country}>
                  {name}
                </option>
              ))}
            </select>
          </Field>
        </div>
      ) : null}
      {hasVat ? (
        <div data-needs-countries="1">
          <Check name="vat" label={form.vat} checked={values.vat} />
        </div>
      ) : null}
    </>
  );
}
