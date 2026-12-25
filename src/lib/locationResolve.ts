import { countries, getCitiesCache, preloadCitiesData } from "@/lib/locations";

function normalizeToken(value: string): string {
  return value.trim().toLowerCase();
}

function findCountryForCitySync(cityName: string): string | null {
  const citiesByCountry = getCitiesCache();
  if (!citiesByCountry) return null;
  const norm = normalizeToken(cityName);
  for (const [country, cities] of Object.entries(citiesByCountry)) {
    if (cities.some((city) => normalizeToken(city) === norm)) return country;
  }
  return null;
}

const COUNTRY_ALIASES: Record<string, string> = {
  nederland: "Netherlands", holland: "Netherlands",
  polska: "Poland", deutschland: "Germany", "españa": "Spain",
  espana: "Spain", france: "France", italia: "Italy",
  "portugal": "Portugal", "românia": "Romania", romania: "Romania",
  "türkiye": "Turkey", turkiye: "Turkey", "україна": "Ukraine",
  belgië: "Belgium", belgie: "Belgium", belgique: "Belgium",
  "österreich": "Austria", osterreich: "Austria", schweiz: "Switzerland",
  "česko": "Czechia", cesko: "Czechia", magyarország: "Hungary",
};

const EMPLOYER_WORDS = /\b(cafe|café|hotel|restaurant|restauracja|winkel|winkelcentrum|koffiebar|bar|bakkerij|sklep|shop|store|bv|b\.v\.|ltd|gmbh|company|group)\b/i;

export function isPlausibleCityName(value: string): boolean {
  const city = value.trim().replace(/^[-–—•*·]\s*/, "");
  if (!city || city !== value.trim()) return false;
  if (/[-–—|/]/.test(city)) return false;
  if (EMPLOYER_WORDS.test(city)) return false;
  if (city.split(/\s+/).length > 3) return false;
  return /^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s.']*[A-Za-zÀ-ÿ]$/.test(city);
}

export function resolveCityCountrySync(
  part1: string,
  part2: string,
): { city?: string; country?: string } {
  const cityPart = part1.trim();
  const regionPart = part2.trim();
  if (!cityPart || !regionPart) return {};
  if (!isPlausibleCityName(cityPart)) return {};

  const aliasCountry = COUNTRY_ALIASES[normalizeToken(regionPart)];
  if (aliasCountry) return { city: cityPart, country: aliasCountry };

  if (countries.includes(regionPart)) {
    return { city: cityPart, country: regionPart };
  }

  const countryFromCity = findCountryForCitySync(cityPart);
  const countryFromRegion = findCountryForCitySync(regionPart);

  if (countryFromCity && countryFromRegion && countryFromCity === countryFromRegion) {
    return { city: cityPart, country: countryFromCity };
  }
  if (countryFromCity) return { city: cityPart, country: countryFromCity };
  if (countryFromRegion) return { city: cityPart, country: countryFromRegion };

  const countryByName = countries.find((c) => normalizeToken(c) === normalizeToken(regionPart));
  if (countryByName) return { city: cityPart, country: countryByName };

  if (findCountryForCitySync(regionPart)) {
    return { city: cityPart, country: findCountryForCitySync(regionPart)! };
  }

  return {};
}

export async function resolveCityCountry(
  part1: string,
  part2: string,
): Promise<{ city?: string; country?: string }> {
  await preloadCitiesData();
  return resolveCityCountrySync(part1, part2);
}

export async function findCountryForCity(cityName: string): Promise<string | null> {
  await preloadCitiesData();
  return findCountryForCitySync(cityName);
}
