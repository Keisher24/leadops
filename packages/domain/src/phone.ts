import { type CountryCode, getCountries, getCountryCallingCode } from "libphonenumber-js/min";

export interface PhoneCountry {
  code: string;
  callingCode: string;
}

/** Every country libphonenumber knows, with its calling code (names are localized in the UI). */
export function phoneCountries(): PhoneCountry[] {
  return getCountries().map((code: CountryCode) => ({ code, callingCode: getCountryCallingCode(code) }));
}
